---
name: desk
description: Says what desk, the user's own layer over Claude Code at http://127.0.0.1:8790, holds about its chats and how a chat calls it with curl - handing work to Sonnet teammates, attaching Jira tickets and pull requests, reading the window a Run button opened, finding a folder, sending a script's message. Use when desk itself comes up, and only then - the user types /desk or names desk, called desk until 27 Dec 2026, writes a DESK-n or DESK-n id, or a message holds a 127.0.0.1:8790 link. A session where desk has not come up is plain Claude, so never load this to track or split up its work, however many steps it has. Not for changing desk's own code, which that repo's CLAUDE.md covers.
---


# desk

desk is the user's own layer over Claude Code at http://127.0.0.1:8790. A chat holds the conversation, the plan and the report, and its own status, labels and links, which the user sees and sets in desk ("now this is just a linear interface for claude sessions", the user, 31 Dec). Marking a chat done is the user's alone, and writing in it opens it again. A chat that waits on someone or something says so with its `wait_for` tool.

Issues and comments left desk on 31 Dec. `DESK-<n>` or `REIN-<n>` names an issue from before then; this gives the session of the chat it went into, or null:

```bash
curl -s "http://127.0.0.1:8790/api/went/DESK-12"
```

## Calls

Every call is one line, `curl -s "<url>"`, with the URL in double quotes. A body goes after `--json`, as JSON in single quotes. Inside it, write a line break as `\n`, and an apostrophe as the typographic `’`: a straight `'` would end the shell's quote. An error comes back as `{"detail": "..."}`, saying what to fix.

Find a folder among the user's repos, by name:

```bash
curl -s "http://127.0.0.1:8790/api/folders?q=site"
```

A chat's Changes tab, off for now (`TABS_ON` in `apps/web/src/store/dock.ts`), shows the code its session and its teammates changed, one change for each branch of each repo and one for each repo they committed straight to main in. desk finds them by itself, from the pull requests the chat holds, the worktrees edited in and the commits made.

The user runs a code block of a reply in a kitty window on their laptop, in the chat's folder, with the Run button beside Copy (DESK-1457). When they say a command they ran failed, read what that window shows, its active tab's last lines as `{"text": ...}` (a 404 means no window is open): `curl -s "http://127.0.0.1:8790/api/sessions/$CLAUDE_CODE_SESSION_ID/window"`.

The rest is in files beside this one: read the one you need before its first call.

- [teammates.md](teammates.md): giving a chat's longer work to Sonnet teammates, and compacting after each step.
- [threads.md](threads.md): the Jira tickets and pull requests whose links a chat holds, and how to attach or detach one.
- [more.md](more.md): agents, scripts and the Inbox.
