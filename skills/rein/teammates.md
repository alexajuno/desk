# Give work of many steps to Sonnet teammates, and compact after each step

For a chat on a rein issue. The chat decides, talks to the user and reads reports. Work that takes more than about ten tool calls, and whose result the chat needs only as a conclusion (a module, a mockup, a diagram, a survey of code, a live check, a service set up), goes to a teammate, so the chat's context holds the reports and not the work. A teammate does not start teammates.

**A teammate is a chat of its own on this chat's issue, as in Claude Code's agent teams.** The issue stays one, this chat is its lead, and the teammate is a Sonnet session the user sees in the Teammates panel under the lead's composer, opens, messages, interrupts and stops there, with no word through the lead. Start one with a name, `[a-z0-9-]{1,30}` and unique among the lead's, and the brief as the message:

```bash
curl -s "http://127.0.0.1:8790/api/sessions/$CLAUDE_CODE_SESSION_ID/teammates" --json '{"name": "dashboard", "message": "<the brief>", "folder": "~/projects/x/.claude/worktrees/dashboard"}'
```

`folder` is where it works, this chat's own when left out; for code, give it a worktree and branch of its own. `model` defaults to `sonnet` and `effort` is optional. Teammates that do not depend on each other start in the same turn.

The brief is all the teammate has, and its session does not load this file, so it holds: the goal in a line; the files and folders it may change and the ones it leaves; what done is, as checks it runs itself; what it does not decide, which it asks the user in its own chat; that it starts no teammates, and the `send` call that reaches the lead; and its report. The lead and its teammates share one task list: the lead files the steps with `TaskCreate` and gives each its `owner`, the teammate's name, and the teammate marks its own in progress and completed. Its last step is its final answer, in 300 words or fewer, with the paths, the commit and the checks' results, and no pasted logs: rein gives that answer to the lead as a note, `teammate <name> finished`, which wakes it.

Talk to a teammate with `send`, and stop one that is no longer needed:

```bash
curl -s "http://127.0.0.1:8790/api/sessions/$CLAUDE_CODE_SESSION_ID/send" --json '{"to": "dashboard", "message": "Also keep the old route."}'
curl -s "http://127.0.0.1:8790/api/sessions/$CLAUDE_CODE_SESSION_ID/teammates/dashboard" -X DELETE
```

A teammate answers its lead the same way with `"to": "lead"`, and reaches another teammate of the same lead by name. In a rein chat Claude Code starts no teammates of its own, so the `Agent` tool with a `name` and the `SendMessage` tool do not make or reach these: use the calls above.

One teammate for one module, and a brief that needs more than about 150 turns is two. After starting them, end the turn: their finished notes wake the chat, with nothing to poll. Read a note and the diff it names, not the teammate's chat. A branch a teammate made, the lead merges once the note holds. The user may have changed small things in a teammate's chat meanwhile, so read the diff, never assume the brief's own result.

A lookup nobody will step into, outside facts (`scout`) or a survey of code (`Explore`), stays an Agent subagent, which rein already draws in the chat.

**Compact after each step.** When a step of a plan is done and its result is somewhere that lasts (a commit, the task list, a teammate's note), run `rein compact` (the self-compact skill) before the next step's first call, naming the next step and the paths and decisions it needs. Under 100k tokens it does nothing. Never in the middle of a step.

**Why:** the user, 5 Dec 2026: "requires the agent to self compact after each step to avoid sending the tool's results and all the stuff you mention above again. and delegate to subagents, that subagents will use sonnet and having well scoped context, input and output", and "i need visibility into subagents. similar to how claude code works with teammate feature, that i can get into an own chat and inspect its work and making local small changes there without asking the main chat". Asked whether workers should be sub-issues, the user: "i don't think subissue is valid, why not just a single issue and main chat and teammate like claude?", then "we just need to clone exactly what does claude code do. the only thing we add is how we visualize it in web version". REIN-1376's chat ran 1,517 turns in one Opus context, compacted four times, cost about $69, and 88% of its cache reads were the main chat's.
