# desk: a chat's threads

A desk chat started from a Slack thread's, a DM's or a mail thread's Inbox row follows that thread: desk attached it as the chat started, and the chat's first message holds it, in a `<desk-thread>` block. A chat follows the threads attached to it with no end, past the 14 days desk keeps their messages. When the user names another thread about the same work ("minhnt opened another thread about it, follow that too"), or you find one, attach it to your chat, by its Slack link, desk's Gmail link to one of its mails, or desk's id for it: `slack:<channel>:<ts>` for a channel's thread, `slack:<channel>` for a DM or a group DM, `mail:<Gmail's thread id>`. The reply gives the thread whole, under `text`, and the threads the chat follows. A thread is one chat's: attaching it moves it from the chat that followed it, which the reply's `says` names. The chat working an issue holds its threads, so a chat that takes an issue over takes them too. A DM is followed only while the chat's issue is open, since a DM has no end. desk refuses a Slack channel the user is not in, since it hears only theirs: tell the user. Let a thread go only when the user says so; its next message reaches a row of its own again. The switch on a thread in the issue’s details, under the chat title’s ⌄, is the user’s: off keeps it attached and holds its new messages back, with no wake, until on gives them to you as one. An issue coming to Done or Dropped switches off all its threads, and reopening it switches them on: so while the work still waits on a message in one of them, set the issue to Waiting, not Done. Read one again as it stands with `GET /api/threads/<id>`.

```bash
curl -s "http://127.0.0.1:8790/api/chats/<chat id>/threads" --json '{"thread": "https://ownego.slack.com/archives/C0123ABCD/p1730612345678900"}'
curl -s "http://127.0.0.1:8790/api/chats/<chat id>/threads" -X DELETE --json '{"thread": "slack:C0123ABCD:1730612345.678900"}'
```

The user answers a thread themselves, in their box above the composer, which Reply on the thread's card in the chat opens. Draft a reply only when they ask you for one: write it whole, as it would go out (Slack's markup, or a mail's plain text with its greeting and sign-off), to a file, and put it in their box, the text as the request's body. It opens there tagged Claude's draft, aimed at that thread: they may edit it, and only their Enter posts it, as them. A newer one you put replaces it. Say in a line that it is in their box, not the reply again. desk refuses a draft on a thread no chat follows, and one in a turn a thread's new message started (below), since the user asked for none. You have no call that sends, and never post, send or react in Slack or Gmail by any other way.

```bash
curl -s "http://127.0.0.1:8790/api/threads/<id>/draft" -X PUT --data-binary @/tmp/reply.txt
```

Each new message in a thread your chat follows comes to you rather than to desk's firewall: desk gathers a minute of them, the user's own left out, and gives them to you in a `<desk-thread wake="…">` block, once your turn ends if you are at work. The user has not seen it. Read it against your work, and end that turn on the call the block names, and leave the issue's state as it is: a thread's message is not the user's. `now` makes the issue's row unread and pops it up, for someone who needs the user today; `later` makes it unread, with no pop-up; `noted` leaves the row as it was, for a message with nothing for the user. When torn, pick later; a turn with no call counts as later. `why` is the row's line after who wrote where; leave it out to show the message itself.

```bash
curl -s "http://127.0.0.1:8790/api/wakes/<wake id>" --json '{"verdict": "now", "why": "flux-dev fails too, which the plan left out"}'
```
