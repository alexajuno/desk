# Teammates

A teammate is a chat on the same issue as a lead chat, a real Agent SDK session of its own. desk clones Claude Code's agent teams ("spawn 3 teammates"): in Claude Code the lead names a teammate with the `Agent` tool, the user selects one in a panel under the prompt, opens its transcript and messages it directly, interrupts it with Esc, stops it with `x`, and toggles the shared task list with Ctrl+T; a finished teammate tells the lead its final answer. Claude Code does not spawn teammates in Agent SDK sessions, which desk runs, so desk does what Claude Code does itself, and the web app draws it. The mockups: `~/.local/share/desk/issues/workers-as-visible-sonnet-chats-and-self-compact/mock-1-lead-panel.png`, `mock-2-idle-collapse.png`, `mock-3-teammate-chat.png`. What Claude Code does: `~/notes/findings/2026-12-05-claude-code-agent-teams-how-it-works.md`.

This file is the contract between the server (`apps/server`) and the app (`apps/web`). Where it is silent, copy Claude Code, then desk's existing code.

## The chat

`Chat` (chats.ts) gets two optional fields, columns of `chats` in db.ts's `ADDED`: `lead`, the lead chat's desk id, and `teammate`, its name. A teammate chat has `issue` set to the lead's issue, `kind: "panel"`, `title` the name, and the folder and cwd the lead gave it (the lead's own by default). A teammate never counts as the issue's chat: `chatsByIssue` and every list that shows one chat for an issue or an Inbox row skip a chat with `lead`. A chat with a `lead` starts no teammates (Claude Code has no nested teams). Stopping a teammate ends its session's process and marks the chat deleted, as `remove` does, and a deleted teammate is not listed.

## Server routes

All are keyed by the calling chat's session id, as `/api/sessions/<id>/compact` is, so a chat calls them with `$CLAUDE_CODE_SESSION_ID`.

- `POST /api/sessions/<lead session>/teammates` with `{"name", "message", "model"?, "effort"?, "folder"?}` starts a teammate on `message`, its brief. `name` is `[a-z0-9-]{1,30}`, unique among the lead's teammates (409), and the caller must be a chat with an issue and no `lead` (409). `model` defaults to `sonnet`. The session runs with `env` `CLAUDE_CODE_TASK_LIST_ID=<lead session id>`, so lead and teammates share one task list, `~/.claude/tasks/<lead session id>/`. Replies `{"chat", "session", "name"}`.
- `POST /api/sessions/<id>/send` with `{"to", "message"}`, Claude Code's SendMessage: `to` is a teammate's name, called by its lead or by a teammate of the same lead, or `lead`, called by a teammate. desk gives it to the session with `agents.tell` and the HANDED note of prompts.ts. Replies `{"delivered": true}`; 404 for a name that is no teammate of the same lead.
- `DELETE /api/sessions/<lead session>/teammates/<name>` stops it (above).
- `GET /api/live/<lead session>/teammates` lists the lead's teammates, oldest first, as `{"name", "chat", "session", "working", "step", "steps", "since"}`: `working` whether a turn runs, `step` the latest tool call as one short line such as `Edit apps/web/src/dashboard/Release.tsx` (null before its first), `steps` its tool calls so far in this turn, `since` when the turn began while it works and when the last one ended otherwise, in milliseconds. It reads the transcript's tail and `turns`, never the whole file.
- `GET /api/live/<lead session>/tasks` lists the shared task list: each `~/.claude/tasks/<lead session id>/<n>.json` as `{"id", "subject", "activeForm", "status", "owner", "blockedBy"}`, by numeric id, `owner` null when none, `blockedBy` only the ids not yet completed.
- A teammate's `/api/live/<its session>` meta (live.ts, `meta()`) adds `lead` (the lead's session id), `lead_issue` (its issue's slug) and `teammate` (its name), and gives no issue head, tabs or Approve: a teammate is not an issue's chat.

## What the lead and a teammate are told

Notes are data only (prompts.ts says desk never tells Claude how to behave). A teammate's first message is the brief inside `HANDED` with `who` = `the lead`. A message by `send` is `HANDED` with `who` = `the lead` or `teammate <name>`. When a teammate's turn ends, whoever started it, desk tells its lead `HANDED` with `who` = `teammate <name> finished` and the turn's final text (the last text of the turn, at most 4000 characters, from the transcript's tail), through `turns.onChange`; nothing is sent for a deleted teammate. The lead's chat is resumed by it as by any other note.

transcript.ts draws such a note as an item `{"t": "mate", "from", "kind", "text"}`, `from` a teammate's name or `lead`, `kind` `finished` for the notice above and `message` for the rest, in place of the PUSH item.

## The app

- Under the lead's composer a Teammates panel, drawn as mock-1 and mock-2, only in a chat that has teammates. The head line: `Teammates`, then `2 working, 1 idle`, then the key hints (`↑↓ select`, `Enter open`, `x stop`) and, when the shared list has tasks, a `Show tasks` / `Hide tasks` button. A row: a state dot (working, idle), the name, the latest step, `14 steps · 4m 12s`. It reads `GET /api/live/<lead>/teammates` once the chat opens, and again every 3 s while a teammate works and whenever a chat row of the issue changes.
- Claude Code's rules: working rows always show; at most three idle rows show, the rest fold into one row `2 idle agents · Enter shows them`; idle rows hide 30 s after the whole panel went idle. Keys, with the composer empty and focused: ↓ moves into the panel and ↑↓ move in it; Enter opens the selected teammate; `x` stops it (`DELETE`, then a toast); Esc clears the selection. The task list has no key, since a browser tab keeps Ctrl+T for itself. A click opens a row, and a row's hover has a stop button.
- The task list above the composer, in a chat that has teammates, comes from `GET /api/live/<lead>/tasks`, not from the transcript's task calls: each row is the subject, the owner on the right, blocked tasks as `blocked by <owners>` with the blocked icon. Same refresh as the panel.
- A teammate opens at `/sessions/<its session>` as a chat of its own, drawn as mock-3, and survives a reload: head `‹ Lead chat` (opens the lead), its name, a model chip, `Working · 4m 12s` or `Idle`, and on the right `Stop teammate`; tabs Chat and Changes only; the composer reads `Message <name>`, its Stop button and Esc interrupt the turn as in any chat; what the user types goes only to it. Its first message draws as a fold, `Brief from the lead`.
- A `mate` item draws as in mock-1 and mock-2, a fold `Agent "<name>" finished` that opens to the answer, as `AgentNote` draws a subagent's finished notice; a `message` item draws as a fold `Message from <from>`.
- Styling follows desk's rules: load the `desk-ui` and `penpot` skills, read `to-code.md`, use tokens and no raw colours (`pnpm --filter web check`).
