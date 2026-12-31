# desk: a chat's links

A desk chat holds the links of the threads attached to it, Jira tickets and GitHub pull requests, with no end. Attaching one is not following it: a change on it sends the chat no message. desk reads each for its name and state, and takes a pull request's branches into Changes. To be woken on a thread's news, follow it with `desk follow <link>` (the follow skill).

Attach a Jira ticket by its browse link (`https://<site>.atlassian.net/browse/ACME-123`), its key (`ACME-123`) or `jira:ACME-123`, and a GitHub pull request by its link (`https://github.com/acme/api/pull/886`), as `acme/api#886`, or `github:acme:api:886`. desk refuses one that its Jira login or gh's cannot read. Attach one when the user names it or you find it is about the same work. A chat that works a Jira ticket attaches it right away, in its first reply's calls, with no asking: when the user names the ticket, or the work turns out to be one ("it should bind right away", the user, 18 Nov). When you learn the ticket moved to QA Review, the chat waits on `QA on ACME-N` (`wait_for`). The chat never moves the ticket: the jira skill says what does.

desk attaches a pull request your chat opens with `gh pr create` or `gh stack submit` by itself, its subagents’ and its teammates’ too, to the lead’s chat: from the link in the command’s output, or, when the output lost it, cut by a `tail` or sent to the background, from GitHub once the turn ends, by the folder the command ran in. So the call is for the rest.

```bash
curl -s "http://127.0.0.1:8790/api/chats/$CLAUDE_CODE_SESSION_ID/threads" --json '{"thread": "https://github.com/acme/api/pull/886"}'
curl -s "http://127.0.0.1:8790/api/chats/$CLAUDE_CODE_SESSION_ID/threads" -X DELETE --json '{"thread": "jira:ACME-123"}'
```

The attach's reply gives the thread whole, under `text`, and the threads the chat holds, under `threads`. A thread is one chat's: attaching it moves it from the chat that held it, which the reply's `says` names. Detach one only when the user says so. Read one a chat holds again as it stands with `GET /api/threads/<id>`.
