# desk: the rest of its API

## Settings, teams, projects and agents

Closing an issue (done or dropped) can close others with it, by the user's Settings › Workflows & automations, as Linear's do: `sub_issue_auto_close` (on unless the user turned it off) closes its open sub-issues the same way, and `parent_auto_close` closes its parent once its last sub-issue is closed. The reply then lists them as `closed`. Approve closes none: an approved issue with a sub-issue still open moves to Waiting on its sub-issues instead of Done, and its last sub-issue to close closes it. So an issue whose work was to split itself into sub-issues ends on its last step's report, as any other, and Approve is safe on it. Read the settings, or change one only when the user asks:

```bash
curl -s "http://127.0.0.1:8790/api/settings"
curl -s "http://127.0.0.1:8790/api/settings" -X PATCH --json '{"parent_auto_close": true}'
```

The same settings hold `chat_model` and `chat_effort`, the model (an alias such as `opus` or `sonnet`) and the effort (`low`, `medium`, `high`, `xhigh` or `max`) a new desk chat starts on, from Settings › Preferences. `chat_pick`, on unless the user turned it off, has Haiku pick them instead from a chat's first message, with those two as its fallback; an agent's chat keeps the agent's own. `GET /api/picks` (`?days=30` by default) lists each pick with the model and effort the chat stands on now and its dollars at list price, and sums them by rule, for when the user asks what the picks save.

Teams have a `title`, a `body` (their description) and a `state`, active or archived, never done. Their `slug` is their identifier, as Linear's: changing it, as `"slug": "site"`, moves the team to a new address, with its issues and projects, and its old slugs, listed as `aliases`, still name it everywhere a team is named. List the active ones (`?state=archived` or `?state=all` for others), read one with its issues, create one, archive one, or change its identifier; put an issue in one with `"team": "<slug>"` as above, and list a team's issues with `/api/issues?team=<slug>&state=all`. Its page is `http://127.0.0.1:8790/team/<slug>`:

```bash
curl -s "http://127.0.0.1:8790/api/teams"
curl -s "http://127.0.0.1:8790/api/teams/<slug>"
curl -s "http://127.0.0.1:8790/api/teams" --json '{"title": "Site", "body": "Ongoing: the site, one piece at a time."}'
curl -s "http://127.0.0.1:8790/api/teams/<slug>" -X PATCH --json '{"state": "archived"}'
curl -s "http://127.0.0.1:8790/api/teams/<slug>" -X PATCH --json '{"slug": "site"}'
```

Projects are Linear's: they finish. Each has a `title`, a `body`, a `team`, a `status` (`backlog`, `planned`, `started` (In Progress), `completed` or `canceled`, moved by hand when the user says so), and a `start` and `target` date, each a day or a vaguer period as Linear's: `2026-11-08`, `2026-11`, `2026-Q4`, `2026-H2` or `2026` (desk also reads `Nov 8`, `May 2027`, `Q4`, `20/05/2027`). List them (`?status=started`, `?team=<slug>`), each with its `progress` in percent; read one with its issues; create one; or change one. Put an issue in one with `"project": "<slug>"`, and list its issues with `/api/issues?project=<slug>&state=all`. Its page is `http://127.0.0.1:8790/project/<slug>`:

```bash
curl -s "http://127.0.0.1:8790/api/projects"
curl -s "http://127.0.0.1:8790/api/projects/<slug>"
curl -s "http://127.0.0.1:8790/api/projects" --json '{"title": "Retire POST /run/sync", "team": "imagenhub", "status": "started", "target": "2026-11-22", "body": "Move every caller off it, then turn it off."}'
curl -s "http://127.0.0.1:8790/api/projects/<slug>" -X PATCH --json '{"status": "completed"}'
```

A project's milestones are its stages, Linear's, in an order: each has a `title`, a `body` and an optional `target` date, and shows how far along its issues are. Reading a project lists them with their `id`, `progress` and which is `current`. Add one (it goes last), change one or move it (`position`, from 0), or delete one; put an issue in one with `"milestone": "<id or title>"`, which must be its project's:

```bash
curl -s "http://127.0.0.1:8790/api/projects/<slug>/milestones" --json '{"title": "Warn callers", "target": "2026-10-24"}'
curl -s "http://127.0.0.1:8790/api/projects/<slug>/milestones/<id>" -X PATCH --json '{"position": 0}'
curl -s "http://127.0.0.1:8790/api/projects/<slug>/milestones/<id>" -X DELETE
curl -s "http://127.0.0.1:8790/api/issues/<issue>" -X PATCH --json '{"milestone": "Warn callers"}'
```

A project's updates are Linear's: a `health`, `on_track`, `at_risk` or `off_track`, and a few lines on what moved, what is next and any risk. A chat leaves an update as a draft for the user, who posts it from the project's Activity; desk keeps no reminder of its own (the user, 21 Oct: "i don't want to manually write"). A chat posts an update with `"draft": true`, and without it only when the user tells you to. A team has updates too, with the same fields at `/api/teams/<slug>/updates`, shown on the team's page. Reading a project gives its `health`; its activity lists its updates, its draft and the changes to it:

```bash
curl -s "http://127.0.0.1:8790/api/projects/<slug>/updates"
curl -s "http://127.0.0.1:8790/api/projects/<slug>/updates" --json '{"health": "at_risk", "body": "Warn callers is done. Teeinblue waits on genai-api #687 before it moves.", "draft": true}'
curl -s "http://127.0.0.1:8790/api/teams/<slug>/updates" --json '{"health": "on_track", "body": "...", "draft": true}'
```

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


## A chat's terminal

Each desk chat has a terminal of its own, in the right half of its screen, which the user opens with the terminal button beside Attach or Ctrl \` and types in: a tmux session named after the chat's id, on the interactive-terminal skill's server, `tmux -L agent`. It starts only when the user or you open it, in the chat's folder with the user's shell, and ends when that shell exits. When the user should watch something run or take it over, such as a dev server, a REPL, a login or a prompt for a code, run it there rather than in your Bash tool ("agent can either drive it or i type it", the user, 31 Oct): start it, which opens it beside the chat on the user's screen, then type into it with that skill's `tt`, by the chat's id. The reply's `started` is false when it ran already: read its screen first, since the user may be typing in it. Never `tt start` or `tt stop` it.

```bash
curl -s "http://127.0.0.1:8790/api/chats/<chat id>/terminal" -X POST
~/.claude/skills/interactive-terminal/scripts/tt send <chat id> 'pnpm dev'
~/.claude/skills/interactive-terminal/scripts/tt read <chat id>
```


## A chat's labels

Each session desk starts asks the pool (`~/projects/pool`) for room on the machine, carrying labels: facts desk gives it, `kind` (an agent's name, issue or chat), `by=user` when the user's own message started it, `agent`, `issue`, `team` and `chat`, its session, and the labels the user or you put on its chat. pool.json's rules match the labels to say whether the session waits for memory, its place in line and the room kept for it (the pool's README); with no rules, only `by=user` goes at once. Label your own chat when the user asks ("or agent to tags it", the user, 15 Nov), by your session's id, `$DESK_SESSION`, or a chat's id; a value null takes one away. A name or value is up to 63 letters, digits, dashes, underscores and dots, starting and ending with a letter or digit, and desk refuses its own names. A session already running takes the change at the pool's next look, and the next start carries it.

```bash
curl -s "http://127.0.0.1:8790/api/chats/$DESK_SESSION/labels" -X PATCH --json '{"labels": {"heavy": "yes", "tier": null}}'
```
