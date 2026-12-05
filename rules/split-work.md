# Give work of many steps to Sonnet workers, and compact after each step

A chat decides, talks to the user and reads reports. Work that takes more than about ten tool calls, and whose result the chat needs only as a conclusion (a module, a mockup, a diagram, a survey of code, a live check, a service set up), goes to a worker, so the chat's context holds the reports and not the work. A worker does not start workers.

**A worker is a chat of its own, on a sub-issue.** File the sub-issue under this chat's issue, with the folder it works in (for code, a branch in a worktree of its own), and start its chat on Sonnet, with the brief as the message:

```bash
curl -s "http://127.0.0.1:8790/api/issues" --json '{"title": "Port the preview dashboard", "parent": "DESK-<n>", "folder": "~/projects/x/.claude/worktrees/dashboard"}'
curl -s "http://127.0.0.1:8790/api/issues/<slug>/chat" --json '{"message": "<the brief>", "model": "sonnet", "from": "'"$CLAUDE_CODE_SESSION_ID"'"}'
```

The user opens the worker from the sub-issue, reads its steps, types to it and changes small things there, with no word through this chat. `model` only picks the model of a chat this call starts.

The brief is all the worker has, so it holds: the goal in a line; the files and folders it may change and the ones it leaves; what done is, as checks it runs itself; what it does not decide, which it asks the user in its chat; and its report. Its last step is one call to the parent issue's chat, in 300 words or fewer, with the paths, the commit and the checks' results, and no pasted logs:

```bash
curl -s "http://127.0.0.1:8790/api/issues/<parent slug>/chat" --json '{"message": "<report>", "from": "'"$CLAUDE_CODE_SESSION_ID"'"}'
```

One worker for one module, and a brief that needs more than about 150 turns is two. Workers that do not depend on each other start in the same turn. Then set the parent issue `"state": "waiting"` with `waiting_on` naming them, and end the turn: their reports wake the chat. Read a report and the diff it names, not the worker's chat. A branch a worker made, the chat merges once the report holds.

A lookup nobody will step into, outside facts (`scout`) or a survey of code (`Explore`), stays an Agent subagent, which desk already draws in the chat.

**Compact after each step.** When a step of a plan is done and its result is somewhere that lasts (a commit, the issue, a worker's report), run `desk compact` (the self-compact skill) before the next step's first call, naming the next step and the paths and decisions it needs. Under 100k tokens it does nothing. Never in the middle of a step.

**Why:** the user, 5 Dec 2026: "requires the agent to self compact after each step to avoid sending the tool's results and all the stuff you mention above again. and delegate to subagents, that subagents will use sonnet and having well scoped context, input and output", and "i need visibility into subagents. similar to how claude code works with teammate feature, that i can get into an own chat and inspect its work and making local small changes there without asking the main chat". DESK-1376's chat ran 1,517 turns in one Opus context, compacted four times, cost about $69, and 88% of its cache reads were the main chat's.
