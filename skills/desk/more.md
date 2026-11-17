# desk: the rest of its API

## Settings and agents

Closing an issue (done or dropped) can close others with it, by the user's Settings › Workflows & automations, as Linear's do: `sub_issue_auto_close` (on unless the user turned it off) closes its open sub-issues the same way, and `parent_auto_close` closes its parent once its last sub-issue is closed. The reply then lists them as `closed`. Approve closes none: an approved issue with a sub-issue still open moves to Waiting on its sub-issues instead of Done, and its last sub-issue to close closes it. So an issue whose work was to split itself into sub-issues ends on its last step's report, as any other, and Approve is safe on it. Read the settings, or change one only when the user asks:

```bash
curl -s "http://127.0.0.1:8790/api/settings"
curl -s "http://127.0.0.1:8790/api/settings" -X PATCH --json '{"parent_auto_close": true}'
```

The same settings hold `chat_model` and `chat_effort`, the model (an alias such as `opus` or `sonnet`) and the effort (`low`, `medium`, `high`, `xhigh` or `max`) a new desk chat starts on, from Settings › Preferences. `chat_pick`, on unless the user turned it off, has Haiku pick them instead from a chat's first message, with those two as its fallback; an agent's chat keeps the agent's own. `GET /api/picks` (`?days=30` by default) lists each pick with the model and effort the chat stands on now and its dollars at list price, and sums them by rule, for when the user asks what the picks save.

An agent's `desk-inbox` front matter says how its turns reach the Inbox: `none`, never on their own; `needs`, only when the turn says so, by the call its message names:

```bash
curl -s "http://127.0.0.1:8790/api/chats/<chat id>/inbox" --json '{"needs": false}'
```

desk runs nothing on a schedule: since 11 Nov a run at a time or on a condition is the machine's, a systemd user timer ("schedule and running scripts, it's the machine's role right? so automation will be removed off desk entirely", the user). A script brings its result to the user through one of their agents (`GET /api/agents`): desk starts a chat with the agent, which opens on the message, as `<desk-push from="...">`, and its reply waits in the Inbox, unless the agent’s `desk-inbox` front matter says otherwise: `none` keeps its turns out of the Inbox, and `needs` puts the message’s own line at its end, naming `POST /api/chats/<chat id>/inbox` with `{"needs": true|false}`, so that its reply makes an Inbox row only when it says true (a turn with no call counts as true). `from` names the sender. `~/projects/muse/bin/agent-run` runs a check and sends what it printed this way, skipping the run when it prints nothing; the sre and journal timers (`agent-*.timer`) use it. When the user asks for a new one, or to be told when something happens, read the automation skill first:

```bash
curl -s "http://127.0.0.1:8790/api/agents/secretary/say" --json '{"message": "Three mails need a reply today: ...", "from": "bin/mail-daily"}'
```


## What wakes cost

desk keeps what each wake's turn cost, in Claude Code's own count, at list price: when the user asks what following threads costs, read it for them. `GET /api/wakes` gives the last 7 days' wakes (`?days=30` for more), each with its verdict, its line, its dollars and the tokens it read, and their sums by day, by chat and by verdict, `per_wake` the average. Beside each wake a gate, Haiku reading the same messages with the issue's document, says wake or skip, in the shadow: the chat still wakes. Its `gate` part sets the two against each other: `pairs` counts each answer of the gate with each verdict of yours, `saved` the wakes a skip would have spared (you noted them), `missed` those it would have lost (you called them now), with what its checks cost and took.

```bash
curl -s "http://127.0.0.1:8790/api/wakes?days=7"
```


## A chat's labels

Each session desk starts asks the pool (`~/projects/pool`) for room on the machine, carrying labels: facts desk gives it, `kind` (an agent's name, issue or chat), `by=user` when the user's own message started it, `agent`, `issue`, `team` and `chat`, its session, and the labels the user or you put on its chat. pool.json's rules match the labels to say whether the session waits for memory, its place in line and the room kept for it (the pool's README); with no rules, only `by=user` goes at once. Label your own chat when the user asks ("or agent to tags it", the user, 15 Nov), by your session's id, `$DESK_SESSION`, or a chat's id; a value null takes one away. A name or value is up to 63 letters, digits, dashes, underscores and dots, starting and ending with a letter or digit, and desk refuses its own names. A session already running takes the change at the pool's next look, and the next start carries it.

```bash
curl -s "http://127.0.0.1:8790/api/chats/$DESK_SESSION/labels" -X PATCH --json '{"labels": {"heavy": "yes", "tier": null}}'
```
