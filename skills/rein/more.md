# rein: the rest of its API

## Agents

rein keeps no model or effort of its own for a new chat to start on. Switching the model in a chat writes it into the user's `~/.claude/settings.json` as `model`, as Claude Code's `/model` does, and the effort is saved there for the model by Claude Code itself; a new chat starts on what that file holds. An agent's chat starts on the model and effort its file names, if it names any.

An agent's `rein-inbox: none` front matter keeps its turns out of the Inbox, whoever started them: they stay in its chat.

rein runs nothing on a schedule: since 11 Nov a run at a time or on a condition is the machine's, a systemd user timer ("schedule and running scripts, it's the machine's role right? so automation will be removed off desk entirely", the user). A script brings its result to the user through one of their agents (`GET /api/agents`): rein starts a chat with the agent, which opens on the message, as `<rein-push from="...">`, and its reply waits in the Inbox, unless the agent’s `rein-inbox: none` keeps its turns out. `from` names the sender. `~/projects/automations/bin/agent-run` runs a check and sends what it printed this way, skipping the run when it prints nothing; the sre timer (`agent-sre.timer`) uses it. The call:

```bash
curl -s "http://127.0.0.1:8790/api/agents/secretary/say" --json '{"message": "Three mails need a reply today: ...", "from": "bin/mail-daily"}'
```
