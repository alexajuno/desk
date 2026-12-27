# desk: a chat's links

A desk chat holds the links of the threads attached to it, Jira tickets and GitHub pull requests, with no end. desk follows nothing: a change on one sends the chat no message. It reads each for its name and state, shows them under Threads on the issue's page, takes a pull request's branches into Changes, and holds an issue open while one of them is open. To be woken on a thread's news, follow it with the follow skill.

Attach a Jira ticket by its browse link (`https://ownego.atlassian.net/browse/IGH-123`), its key (`IGH-123`) or `jira:IGH-123`, and a GitHub pull request by its link (`https://github.com/qikify/genai-api/pull/886`), as `qikify/genai-api#886`, or `github:qikify:genai-api:886`. desk refuses one that its Jira login or gh's cannot read. Attach one when the user names it or you find it is about the same work. A chat that works an Ownego Jira ticket (IGH and the other keys the jira skill names), as its issue's own work, attaches it right away, in its first reply's calls, with no asking: when the user names the ticket, or the work turns out to be one ("it should bind right away", the user, 18 Nov). Its status then moves the issue, the one state a chat sets unasked: when you learn the ticket moved, QA Review sets `{"state": "waiting", "waiting_on": "QA on IGH-N"}`, Re-open sets `{"state": "running"}`, Done sets `{"state": "done", "landed": "IGH-N Done"}`, and any other status leaves the issue as it is. The chat never moves the ticket: genai-delivery's service on the preview box does, from its PRs' GitHub events (Developer Review while a PR waits, QA Review once all are approved, Done once QA passed and the code is in master).

desk attaches a pull request your chat opens with `gh pr create` or `gh stack submit` by itself, its subagents’ and its teammates’ too, to the lead’s chat: from the link in the command’s output, or, when the output lost it, cut by a `tail` or sent to the background, from GitHub once the turn ends, by the folder the command ran in. So the call is for the rest.

```bash
curl -s "http://127.0.0.1:8790/api/chats/$CLAUDE_CODE_SESSION_ID/threads" --json '{"thread": "https://github.com/qikify/genai-api/pull/886"}'
curl -s "http://127.0.0.1:8790/api/chats/$CLAUDE_CODE_SESSION_ID/threads" -X DELETE --json '{"thread": "jira:IGH-123"}'
```

The attach's reply gives the thread whole, under `text`, and the threads the chat holds, under `threads`. A thread is one chat's: attaching it moves it from the chat that held it, which the reply's `says` names. The chat working an issue holds its threads, so a chat that takes an issue over takes them too. Detach one only when the user says so. Read one a chat holds again as it stands with `GET /api/threads/<id>`.

The user adds and removes tickets and pull requests under Threads on the issue’s page, and desk tells the chat nothing of it, so read them with `GET /api/page/issue-threads?slug=<slug>` when you need to know them. To add one to an issue with no chat, send `{"link": "IGH-123"}` to `POST /api/issues/<slug>/links`, or `links`, a list, when you file the issue; `DELETE` with the same body takes one off. It goes to the issue's chat as that starts.
