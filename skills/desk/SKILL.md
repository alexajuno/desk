---
name: desk
description: Files, finds, updates and starts issues in desk, the user's own workspace at http://127.0.0.1:8790, through its JSON API with curl. Use whenever the user types /desk with a request, whenever a chat's first message holds a <desk-thread> block, whenever work should be parked for later, an issue filed or changed, desk's backlog or a running issue looked up, or an issue's own Claude Code session started in the background, or an automation set up (an agent run at a time or on a condition, its report in desk's Inbox), even when desk is not named. Triggers include "park this", "add it to desk", "file an issue for that", "put it in the backlog", "what's running in desk", "start that issue", "hand it off to an agent", "every morning check X and tell me", "new automation". Not for reading or writing Jira or Linear tickets (following a Jira ticket or a GitHub pull request as a chat's thread is desk's, in threads.md).
---

# desk

desk keeps the user's work as issues, in its database. Each issue has one document, its body, in Markdown. The issue's folder holds only its files, such as screenshots. The user sees an issue at `http://127.0.0.1:8790/issue/<slug>`.

Change issues through the API below. The database is the only record: no file holds an issue's document, so read it with the call below, and write it only through the API.

## Calls

Every call is one line, `curl -s "<url>"`, with the URL in double quotes. A body goes after `--json`, as JSON in single quotes. Inside it, write a line break as `\n`, and an apostrophe as the typographic `’`: a straight `'` would end the shell's quote. An error comes back as `{"detail": "..."}`, saying what to fix.

An issue's fields:

- `title`: a new one gives the issue a new slug, made from it as a new issue's is, which the reply holds; the old slug stops working, so use the new one from then on
- `body`: the issue's document, Markdown under `##` headings. `## Context` is what the user asks, in a line or two, in their words, quoted and dated, not their whole message. A body sent to an issue sets the sections it holds, and the others stay
- `priority`: urgent, high, medium, low or none
- `state`: backlog (parked work), running (shown as In progress), waiting (on someone or something outside desk, such as QA or CI; a chat's next turn moves it back to In progress), landing (only the user's Approve sets it), done or dropped
- `waiting_on`: for a waiting issue, who or what it waits on, such as `QA on #570`, sent with `"state": "waiting"` or on its own after; desk notes since when, and drops both when the issue leaves waiting
- desk moves an issue's state itself. Set one only when the user asks; the one exception is a bound Jira ticket's status (threads.md)
- `landed`: for a done issue, where its work landed: the commit and its branch, or the pull request's link (which becomes the issue's `link`)
- `lands`: bash commands the issue page's Approve button runs, for an issue in progress, as `{"steps": ["<a bash command>", ...], "landed": "<where the work will have landed>"}`. desk shows Approve once it came, runs the steps the user left ticked, in order, in the issue's folder, and marks the issue done; a step that fails messages the issue's chat with its output. `"steps": []` moves the issue to Done at once
- `parent`: the slug of the issue it belongs under, or null
- `labels`: what the issue is about, as `key:value` pairs, one value a key, such as `{"project": "desk", "kind": "ui"}`; a key is lowercase letters, digits, `-` and `_`, a value one word with no comma or colon. A body's `labels` sets each key it names, a value `null` taking that key away, or one label as `"project:muse"` (`"project:"` takes it away); the others stay. `project` is the user's own projects, as `desk` or `imagenhub`. Labels replaced Linear's teams and projects on 17 Nov ("for a personal workspace, i don't think teams and projects are a good idea", the user): `team` and `project`, sent as before, set the labels `project` and `epic`. They were named tags until that evening ("label is a more standardize name in development", the user), and desk still takes `tags` and `tag=`. The Issues list filters and groups by any key
- `due`: its due date, a day, such as `2026-11-08` (desk also reads `Nov 8` or `20/05/2027`), or null. The Inbox tells the user the day before, and the day after it passes
- `folder`: where its chat works, usually a repo, such as `~/projects/desk`

List the open issues, or search them by the words in their title or body, best match first. Add `&state=all` to include done and dropped ones, or pick states with a list such as `state=running,waiting`, and `&label=project:desk` to keep one label's:

```bash
curl -s "http://127.0.0.1:8790/api/issues?q=login+redirect"
```

Read one issue, with its body (the document) and the names of its files:

```bash
curl -s "http://127.0.0.1:8790/api/issues/<slug>"
```

Create one. Only the title is required; a new issue waits in the backlog with no priority. The reply holds its slug:

```bash
curl -s "http://127.0.0.1:8790/api/issues" --json '{"title": "Fix the login redirect", "priority": "high", "folder": "~/projects/site", "body": "## Context\n\nThe user, 14 Oct: \"after login it lands on /\""}'
```

Attach this chat to an issue by filing it with `"chat"`, the chat's id, `$CLAUDE_CODE_SESSION_ID`. With no `state`, the issue waits in the backlog and the chat stays where it runs. desk moves the chat into the issue's folder once its turn ends. A chat with an open issue of its own cannot file another with its id (409).

```bash
curl -s "http://127.0.0.1:8790/api/issues" --json '{"title": "Fix the login redirect", "state": "running", "folder": "~/projects/site", "chat": "'"$CLAUDE_CODE_SESSION_ID"'"}'
```

Set fields, sending only the ones that change; null clears a parent or a folder:

```bash
curl -s "http://127.0.0.1:8790/api/issues/<slug>" -X PATCH --json '{"priority": "urgent", "labels": {"project": "desk"}}'
```

Write one section of the document, with the Markdown as the request's body. Its own headings start at `###`, since a `##` would start another section; an empty one takes the section out. GET reads it back. desk draws ```` ```d2 ```` blocks.

```bash
curl -s "http://127.0.0.1:8790/api/issues/<slug>/sections/<name>" -X PUT --data-binary @<file>
curl -s "http://127.0.0.1:8790/api/issues/<slug>/sections/<name>"
```

Find the folder for an issue among the user's repos, by name:

```bash
curl -s "http://127.0.0.1:8790/api/folders?q=site"
```

Send a message to an issue's chat. desk gives it to that chat, at once or after its turn, or starts one in the issue's folder when it has none; the reply says whether one was `started`. `from`, this chat's id, gives it this chat's conversation:

```bash
curl -s "http://127.0.0.1:8790/api/issues/<slug>/chat" --json '{"message": "The user, 29 Oct: \"do all the portal side at once\".", "from": "'"$CLAUDE_CODE_SESSION_ID"'"}'
```

Start an issue's own chat, as Start on its page does, on the issue's title, link and document. A 409 "Workspace not trusted" means the user has to press Trust folder on the issue's page first.

```bash
curl -s "http://127.0.0.1:8790/api/issues/<slug>/start" --json '{}'
```

The rest of desk's API is in files of their own, beside this one: read the one you need before its first call.

- [threads.md](threads.md): a chat's Slack and mail threads, drafting a reply in the user's box, and the wakes a thread's new messages bring.
- [stack.md](stack.md): a repo's stack, where a repo with `.claude/desk-stack.json` runs its checks (`/check`).
- [more.md](more.md): closing settings and the other settings, agents and automations and the Inbox, and what wakes cost.
