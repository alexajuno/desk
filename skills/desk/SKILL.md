---
name: desk
description: Files, finds, updates and starts issues in desk, the user's own workspace at http://127.0.0.1:8790, through its JSON API with curl, and says how a chat on an issue works - keeping its state and landing true, handing work to Sonnet teammates, following Jira tickets, pull requests and Slack threads, running a repo's stack (/check), setting up automations. Use when desk itself comes up, and only then - the user types /desk or names desk ("file a desk issue", "park this in desk", "what's running in desk", "a desk automation"), writes a DESK-n id, or a message holds a 127.0.0.1:8790/issue link, as the first message of a chat started from an issue's page does, or a desk-thread block. A session where desk has not come up is plain Claude, so never load this to track or split up its work, however many steps it has. Not for changing desk's own code, which that repo's CLAUDE.md covers.
---


# desk

desk is the user's workspace at http://127.0.0.1:8790, and it adds metadata around Claude Code's sessions ("so the idea of desk is adding metadata around claude's sessions", the user, 3 Dec): the chat holds the conversation, the plan and the report, and its issue holds what the work is and where it stands. desk keeps the issues in its database. Each issue has one document, its body, in Markdown: the few lines of description its page shows under the title. The issue's folder holds only its files, such as screenshots. Each issue has an ID, `DESK-<n>`, that never changes, and a slug that follows its title. The user sees it at `http://127.0.0.1:8790/issue/DESK-<n>`, and every call below takes the ID wherever it shows `<slug>`. `DESK-<n>` written in an issue's body or a chat message links that issue, so refer to another issue by its ID.

## A chat on an issue

A chat works on an issue when it started on one, whose title and link open its first message, when the user asks for one, or when desk filed one for it. desk files the issue of every new chat itself, unless it starts with one of the user's agents (`@chat` to only talk), as the chat's first message starts it, so the links the chat follows show in the issue's details ("in code mode, i always wanna create a desk issue to show the binded links", then "i thought we agreed that whenever there is a session in code mode, it'll create a desk issue", the user, 18 Dec): In progress, in the chat's folder, titled by the first line of the user's message, with the `project` label the folder's other issues carry, outside the home folder. desk says nothing of it to the chat, since a message of its own cost a turn ("that cost the agent another turn of response", the user, 20 Dec), so once you need it, ask which issue is this chat's:

```bash
curl -s "http://127.0.0.1:8790/api/sessions/$CLAUDE_CODE_SESSION_ID/issue"
```

Give it then a title naming the problem and its description, the `body` below, when it has none, and keep it true from there as below. A quick question needs neither. Any other chat, one of the user's agents' or a `claude` in a terminal, is plain Claude: file no issue for its work, and don't offer one ("starting a session means claude is just bare. desk issue will be triggered by mentioning desk. or i'll type desk skill directly", the user, 11 Dec).

When the user types `/desk` alone, or asks for this chat's work to be an issue, file one for the chat: with its chat id, `"state": "running"`, a title naming the problem, its `folder` and its `project` label, and its description, the `body` below (the attach call below); a 409 means it has one already, the usual case: set that one's fields instead. Only a chat desk runs can take one (its `$CLAUDE_CODE_ENTRYPOINT` is `sdk-ts`); from a terminal, file the issue without the chat id.

When the work is finished, look in the last report at what is left over, and only then touch the issue:

- Nothing left: do nothing. desk marks the issue done once the user has read the reply and the chat has been quiet for a day, and reopens it when they write in it again, so never mark it done yourself unless the user asks.
- This work is not finished and waits on someone or something outside the chat, such as a person, QA, CI or a deploy: send `waiting_on` with `"state": "waiting"`.
- A separate problem turned up: file it as a new issue, with no `"chat"` so that it waits in the backlog, and name its ID in the report.

The user, 20 Dec: "if there are any problems left in the session. We will mark it either in ... wait status. Or we will create a separate issue. It's more like a project management here".

Then keep the issue's metadata true as the work goes: a new title when the problem turns out to be another, `waiting_on` with `"state": "waiting"` when it waits outside desk, `lands` with the report of each piece of work that lands, `landed` once it landed by other means. Work of more than about ten tool calls goes to teammates: read [teammates.md](teammates.md) before starting it.

Change issues through the API below. The database is the only record: no file holds an issue's document, so read it with the call below, and write it only through the API.

## Calls

Every call is one line, `curl -s "<url>"`, with the URL in double quotes. A body goes after `--json`, as JSON in single quotes. Inside it, write a line break as `\n`, and an apostrophe as the typographic `’`: a straight `'` would end the shell's quote. An error comes back as `{"detail": "..."}`, saying what to fix.

An issue's fields:

- `title`: a new one gives the issue a new slug, made from it as a new issue's is, which the reply holds; the old slug stops working, while its ID stays
- `body`: the issue's description, in Markdown. Write it when you file the issue, in two or three lines with no headings: what the problem is, then `Done means:` and what will be true once it is solved. Take it from what the user said, in plain words for someone who has not read the chat, and ask nothing only to fill it in. The plan, the progress and the report stay in the issue's chat, since no one reads them twice ("we stop creating separate cards or info ... nobody reads that", the user, 3 Dec), so change the description only when the problem turns out to be another. From 3 to 17 Dec agents left it empty, until the user found that "the issue has no default description" (DESK-1490). Work parked from another chat, whose own chat will start later on the title and body alone, also gets the user's ask in their words, quoted and dated
- `priority`: urgent, high, medium, low or none
- `state`: backlog (parked work), running (shown as In progress), waiting (on someone or something outside desk, such as QA or CI; a chat's next turn moves it back to In progress), landing (only the user's Approve sets it), done or dropped
- `waiting_on`: for a waiting issue, who or what it waits on, such as `QA on #570`, sent with `"state": "waiting"` or on its own after; desk notes since when, and drops both when the issue leaves waiting
- desk moves an issue's state itself: In progress as its chat starts, Done after a day of silence (never with a reply unread or ending on a question, a due date, an open pull request, ticket or sub-issue, or Approve to press), and In progress again when the user writes in a done one. Set one only when the user asks; the exceptions are `running` on the issue a chat files for itself, `waiting` above, and a bound Jira ticket's status (threads.md)
- `landed`: for a done issue, where its work landed: the commit and its branch, or the pull request's link (which becomes the issue's `link`)
- `lands`: bash commands the issue page's Approve button runs, for an issue in progress, as `{"steps": ["<a bash command>", ...], "landed": "<where the work will have landed>"}`. desk shows Approve once it came, runs the steps the user left ticked, in order, in the issue's folder, and marks the issue done; a step that fails messages the issue's chat with its output. `"steps": []` moves the issue to Done at once. You decide whether Approve finishes the issue: when more of its work follows this landing, such as the next step of a long plan, add `"state": "running"` inside `lands` and it stays In progress, or `"state": "waiting", "waiting_on": "QA on #570"` when it then waits outside desk; the card says which. Leave `state` out on the last landing only. Approve sends the chat nothing when its steps pass, so say in the report what comes next. After a failed step that you landed yourself, send the issue's own `state`, which takes the steps back ("approve doesn't mean the issue's done ... we should let the agent decides if approve changes the issue's status or not", the user, 25 Dec)
- `parent`: the ID or slug of the issue it belongs under, or null
- `labels`: what the issue is about, as `key:value` pairs, one value a key, such as `{"project": "desk", "kind": "ui"}`; a key is lowercase letters, digits, `-` and `_`, a value one word with no comma or colon. A body's `labels` sets each key it names, a value `null` taking that key away, or one label as `"project:muse"` (`"project:"` takes it away); the others stay. `project` is the user's own projects, as `desk` or `imagenhub`. Labels replaced Linear's teams and projects on 17 Nov ("for a personal workspace, i don't think teams and projects are a good idea", the user): `team` and `project`, sent as before, set the labels `project` and `epic`. They were named tags until that evening ("label is a more standardize name in development", the user), and desk still takes `tags` and `tag=`. The Issues list filters and groups by any key
- `due`: its due date, a day, such as `2026-11-08`, or a day and a local time, `2026-11-08T20:00` (desk also reads `Nov 8`, `Nov 8 8pm` or `20/05/2027`), or null. The Inbox and the phone tell the user at 09:00 the day before, at that time when it has one, and at 09:00 the day after
- `folder`: where its chat works, usually a repo, such as `~/projects/desk`

List the open issues, or search them by the words in their title or body, best match first. Add `&state=all` to include done and dropped ones, or pick states with a list such as `state=running,waiting`, and `&label=project:desk` to keep one label's:

```bash
curl -s "http://127.0.0.1:8790/api/issues?q=login+redirect"
```

Read one issue, with its body (the document) and the names of its files:

```bash
curl -s "http://127.0.0.1:8790/api/issues/<slug>"
```

Create one. Only the title is required; a new issue waits in the backlog with no priority. The reply holds its ID and slug:

```bash
curl -s "http://127.0.0.1:8790/api/issues" --json '{"title": "Fix the login redirect", "priority": "high", "folder": "~/projects/site", "body": "The user, 14 Oct: \"after login it lands on /\""}'
```

Attach this chat to an issue by filing it with `"chat"`, the chat's id, `$CLAUDE_CODE_SESSION_ID`. With no `state`, the issue waits in the backlog and the chat stays where it runs. desk moves the chat into the issue's folder once its turn ends. A chat with an open issue of its own cannot file another with its id (409).

```bash
curl -s "http://127.0.0.1:8790/api/issues" --json '{"title": "Fix the login redirect", "state": "running", "folder": "~/projects/site", "body": "After signing in, people land on / instead of the page they came from.\n\nDone means: they land back on that page.", "chat": "'"$CLAUDE_CODE_SESSION_ID"'"}'
```

Set fields, sending only the ones that change; null clears a parent or a folder:

```bash
curl -s "http://127.0.0.1:8790/api/issues/<slug>" -X PATCH --json '{"priority": "urgent", "labels": {"project": "desk"}}'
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

## Comments on an issue

The user writes comments on an issue's page, in threads under Activity, as on Linear. One that says `@claude`, and every reply after it in that thread, reaches the issue's chat as a message, "Comment on DESK-<n>, thread t-…". Answer in the thread, with the call the message gives, since that is where the user reads it, and say in the chat only what the thread does not. Add `"resolve": true` only once you did what the comment asks: resolving folds the thread away, so an answer the user has yet to read stays open, for them to resolve.

A comment with no `@claude` is a note, which no chat is told of. Read an issue's threads when you start work on it:

```bash
curl -s "http://127.0.0.1:8790/api/issues/<slug>/comments"
```

The page's activity is desk's own record of what changed on the issue and who changed it, so write no comment or line of your own to say so.

## Something the user must do

One action for the user to do, such as "call the bank", is an issue too, labelled `kind:todo`, with a `due` that holds the time they can do it. desk had a todo list of its own until 20 Dec: "building the to-do app is kind of useless. i think we should reuse the issue tab" (the user).

```bash
curl -s "http://127.0.0.1:8790/api/issues" --json '{"title": "Call the bank", "body": "The card expires Friday.\n\nFiled by <your name>.", "due": "2026-12-18T20:00", "labels": {"kind": "todo"}}'
curl -s "http://127.0.0.1:8790/api/issues?label=kind:todo"                                        # the open ones
curl -s "http://127.0.0.1:8790/api/issues/<slug>" -X PATCH --json '{"due": "2026-12-19T20:00"}'   # moves it; {"state": "done"} once it is done
```

It reaches the Inbox and the phone at that time, and again at 09:00 the day after if it is still open, without the alarm the day before that other issues get. With a day and no time it alarms as any issue does, and with no `due` never. Say in the body, in one line, why it matters now.

## Calendar

desk reads the user's Google Calendar, so read the coming days before you plan their time, and add an event only once the user has agreed to it. Every calendar they show is read, merged and sorted by start, with local times.

```bash
curl -s "http://127.0.0.1:8790/api/calendar/events?from=2026-12-19&days=3"   # from defaults to today, days to 7 (1 to 62)
curl -s http://127.0.0.1:8790/api/calendar/events --json '{"title": "Dinner with An", "start": "2026-12-20T19:00", "end": "2026-12-20T21:00", "location": "Home", "from": "<your name>"}'
curl -s -X PATCH http://127.0.0.1:8790/api/calendar/events/<id> --json '{"start": "2026-12-20T20:00"}'    # title, start, end, location, description, remind; null clears
curl -s -X DELETE http://127.0.0.1:8790/api/calendar/events/<id>
```

An all-day event has `start` and `end` as days, the last day inclusive. `start` alone on a PATCH moves the event and keeps its length. `remind` is minutes before, up to five, as popups. A POST for a title and start the calendar already has answers 409 with that event, so running it twice adds it once. Never put money in a title, place or description: an amount such as `146k`, `$5` or `1,200,000` gets a 422. desk removes or moves only what it added (`"added": true`); the user's own events answer 403. Put your name in `from`.

## An issue's changes

The Changes tab of the issue's chat shows the issue's code as the user reviews it: one change for each branch of each repo its chats and their teammates worked on, compared with its pull request's base, or the nearest of dev, main and the issue's other branches, and one for each repo they committed straight to main in. desk finds the branches by itself, from the pull requests the chat follows, the worktrees its chats edited in and the commits they made, so a pull request attached is enough. List what it found, with each change's `id`:

```bash
curl -s "http://127.0.0.1:8790/api/issues/<slug>/changes"
```

Add a branch it missed, such as one a script made, by the folder of its checkout or worktree, with `"branch"` when another is checked out there; and take out, by its id, one that is not the issue's work, which desk then leaves out for good:

```bash
curl -s "http://127.0.0.1:8790/api/issues/<slug>/changes" --json '{"folder": "~/projects/site/.claude/worktrees/login"}'
curl -s "http://127.0.0.1:8790/api/issues/<slug>/changes/<id>" -X DELETE
```

The user's comments there reach the chat as one message, "Review of the changes", which says how to answer each thread. A thread's lines are quoted as they stood when the user wrote it.

The user runs a code block of a reply in a kitty window on their laptop, in the chat's folder, with the Run button beside Copy (DESK-1457). When they say a command they ran failed, read what that window shows, its active tab's last lines as `{"text": ...}` (a 404 means no window is open): `curl -s "http://127.0.0.1:8790/api/sessions/$CLAUDE_CODE_SESSION_ID/window"`.

The rest is in files beside this one: read the one you need before its first call.

- [teammates.md](teammates.md): giving an issue's longer work to Sonnet teammates, and compacting after each step.
- [threads.md](threads.md): the Jira tickets, pull requests and Slack threads or channels a chat follows, and the wakes a thread's new messages bring.
- [stack.md](stack.md): a repo's stack, where a repo with `.claude/desk-stack.json` runs its checks (`/check`).
- [more.md](more.md): closing settings and the other settings, agents and automations and the Inbox, and what wakes cost.
