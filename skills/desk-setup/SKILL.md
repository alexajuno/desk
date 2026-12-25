---
name: desk-setup
description: Connects a new desk to the tools its user works in, Jira, Confluence and Slack first, through the connectors of their own Claude account, checks that each one answers, and starts their first issue. Use when the `setup` agent opens a chat, and whenever the user asks to connect, reconnect or check Jira, Slack or another tool in desk, or says "set me up", "connect Jira", "connect Slack" or "why can't you see my tickets".
---

# Setting desk up

desk is an interface over Claude Code. What a chat can reach is what Claude Code can reach, so connecting a tool means connecting it to the user's own Claude account. Every chat started afterwards has it.

## 1. See what is there

```bash
claude auth status
claude mcp list
```

- `authMethod` should be the claude.ai sign-in. With an API key or a long-lived token the connectors never load: say that this desk is signed in the wrong way and who set it up has to sign it in again, and stop there.
- A connector shows in the list with claude.ai in front of its name. Connected means it is ready. Skip the steps for what is ready already, and say so.

Then greet them, say in one sentence what desk will do for them, and offer the first connection that is missing.

## 2. Connect a tool

One tool at a time, the one they work in most first. Jira and Confluence are one connector, Atlassian.

1. Give them this link, and the name to look for: https://claude.ai/customize/connectors
2. Tell them to press Connect beside it, sign in as they always do, and allow it. Then they come back and tell you.
3. Run `claude mcp list` again and look for it.

| What they see | What it means | What you do |
|---|---|---|
| The tool is not in the list | Their company's Claude plan has not turned it on | An owner turns it on once for everyone, under Organization settings, Connectors. Write them the one-line request to send |
| "Request" in place of Connect | The same | They press Request, and you go on with the next tool |
| The tool itself asks for an admin's approval | Their Jira or Slack admin has to allow it | Say who has to approve it, and go on |
| Connected there, missing here | This desk is signed in to another Claude account, or another organization | Compare it with the account in `claude auth status` |

## 3. Check that it answers

This chat started before the connection, so it cannot use the tool. A new Claude can:

```bash
claude -p "Using Jira only, list up to 5 open tickets assigned to me: key, status, title. If you cannot reach Jira, say only NO." --allowedTools "mcp__claude_ai_Atlassian*"
```

Take the tool's prefix from the name in `claude mcp list`, its spaces and dots as underscores. Show them what came back in a line or two, so they see their own tickets. Read only: post, comment and change nothing while you check.

## 4. Start the first piece of work

Offer the one ticket from the check that fits best, and ask whether to start it. When they agree, file it as an issue and start it, so its chat has the tools:

```bash
curl -s "http://127.0.0.1:8790/api/issues" --json '{"title": "<the ticket’s title>", "folder": "~/projects", "body": "<the ticket’s key and link>\n\n<what they asked for>"}'
curl -s -X POST "http://127.0.0.1:8790/api/issues/<slug>/start"
```

Give them the issue's link, and end with three lines: where new replies show (the Inbox), how to start another piece of work (New chat, then write what they want), and that `@setup` brings you back.

## Never

- Never ask for a password, and never take one. A sign-in happens on the tool's own page.
- Never connect a tool with someone else's account or token.
- Never tell them a tool is connected before step 3 answered.
