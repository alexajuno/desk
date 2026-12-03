# desk: the rest of its API

## Settings and agents

Closing an issue (done or dropped) can close others with it, by the user's Settings › Workflows & automations, as Linear's do: `sub_issue_auto_close` (on unless the user turned it off) closes its open sub-issues the same way, and `parent_auto_close` closes its parent once its last sub-issue is closed. The reply then lists them as `closed`. Approve closes none: an approved issue with a sub-issue still open moves to Waiting on its sub-issues instead of Done, and its last sub-issue to close closes it. So an issue whose work was to split itself into sub-issues ends on its last step's report, as any other, and Approve is safe on it. Read the settings, or change one only when the user asks:

```bash
curl -s "http://127.0.0.1:8790/api/settings"
curl -s "http://127.0.0.1:8790/api/settings" -X PATCH --json '{"parent_auto_close": true}'
```

desk has no setting for the model or effort a new chat starts on, and keeps none of its own. Switching the model in a chat writes it into the user's `~/.claude/settings.json` as `model`, as Claude Code's `/model` does, and the effort is saved there for the model by Claude Code itself; a new chat starts on what that file holds. An agent's chat starts on the model and effort its file names, if it names any.

An agent's `desk-inbox: none` front matter keeps its turns out of the Inbox, whoever started them: they stay in its chat.

desk runs nothing on a schedule: since 11 Nov a run at a time or on a condition is the machine's, a systemd user timer ("schedule and running scripts, it's the machine's role right? so automation will be removed off desk entirely", the user). A script brings its result to the user through one of their agents (`GET /api/agents`): desk starts a chat with the agent, which opens on the message, as `<desk-push from="...">`, and its reply waits in the Inbox, unless the agent’s `desk-inbox: none` keeps its turns out. `from` names the sender. `~/projects/automations/bin/agent-run` runs a check and sends what it printed this way, skipping the run when it prints nothing; the sre timer (`agent-sre.timer`) uses it. The call:

```bash
curl -s "http://127.0.0.1:8790/api/agents/secretary/say" --json '{"message": "Three mails need a reply today: ...", "from": "bin/mail-daily"}'
```


## What wakes cost

desk keeps what each wake's turn cost, in Claude Code's own count, at list price: when the user asks what following threads costs, read it for them. `GET /api/wakes` gives the last 7 days' wakes (`?days=30` for more), each with its verdict, its line, its dollars and the tokens it read, and their sums by day, by chat and by verdict, `per_wake` the average. Beside each wake a gate, Haiku reading the same messages with the issue's document, says wake or skip, in the shadow: the chat still wakes. Its `gate` part sets the two against each other: `pairs` counts each answer of the gate with each verdict of yours, `saved` the wakes a skip would have spared (you noted them), `missed` those it would have lost (you called them now), with what its checks cost and took.

```bash
curl -s "http://127.0.0.1:8790/api/wakes?days=7"
```
