---
name: desk-setup
description: Connects a new desk to the tools its user works in, Jira, Confluence and Slack first, through their own Claude account's connectors or their own token, checks that each one answers, and starts their first issue. Use when the `setup` agent opens a chat, and whenever the user asks to connect, reconnect or check Jira, Slack or another tool in desk, or says "set me up", "connect Jira", "connect Slack" or "why can't you see my tickets".
---

# Setting desk up

desk is an interface over Claude Code. What is right for a tool depends on whose Claude account this desk is signed in to:

```bash
claude auth status | jq '{loggedIn, authMethod, email, subscriptionType}'
jq '.disableClaudeAiConnectors // false' ~/.claude/settings.json
```

- **Shared with colleagues**: a connector belongs to the account, so everyone on it could read what one person connects. Never send the user to claude.ai's connectors. Connect Jira with their own token (2b), and tell them any other tool is not available here yet. When the setting says `true`, the account is shared: never turn it back on.
- **Theirs alone**: connect tools as the account's connectors (2a).

When the setting says `false`, ask, naming the email: is this Claude account only yours, or do colleagues use it too? Take a company's account, or any doubt, as shared.

## 1. Greet them

Say in one sentence what desk will do for them, and offer the first connection that is missing: with connectors, `claude mcp list` shows the ones that work with claude.ai in front of the name; with a token, step 3's check answers. Skip what is ready already, and say so.

## 2a. A connector

One tool at a time. Jira and Confluence are one connector, Atlassian.

1. Give them https://claude.ai/customize/connectors and the name to look for.
2. They press Connect beside it, sign in as they always do, allow it, come back and tell you.
3. Look for it in `claude mcp list`.

When the tool is missing there or shows Request, an owner of their Claude plan turns it on once for everyone, under Organization settings, Connectors: write them the one line to send, and go on. When it is connected there and missing here, this desk is signed in to another Claude account: compare it with `claude auth status`.

A chat that started before the connection cannot use it, so check with a new Claude, the prefix taken from the name in `claude mcp list`:

```bash
claude -p "Using Jira only, list up to 5 open tickets assigned to me: key, status, title. If you cannot reach Jira, say only NO." --allowedTools "mcp__claude_ai_Atlassian*"
```

## 2b. Jira with their own token

1. Ask for the email they use in Jira, and give them this link: https://id.atlassian.com/manage-profile/security/api-tokens
2. They press Create API token, name it `desk`, pick the latest expiry it offers, press Create, then Copy, and paste it here. Say that it lets desk do in Jira what they can do, under their name, that it is kept only on this desk, and that the same page takes it back.
3. Save it, the site from this company's CLAUDE.md or from the user:

```bash
umask 077; mkdir -p ~/.config/desk; f=~/.config/desk/settings.json; [ -s "$f" ] || echo '{}' > "$f"
printf '%s' '<the token>' > ~/.config/desk/jira-token
new=$(jq --arg site 'https://<site>' --arg email '<their email>' '. + {"jira.site": $site, "jira.email": $email, "jira.tokenCommand": "cat ~/.config/desk/jira-token"}' "$f") && printf '%s\n' "$new" > "$f"
```

Never repeat the token in a reply.

## 3. Check that it answers

With a token, first whose login it is, then their tickets:

```bash
s=~/.config/desk/settings.json; a="$(jq -r '."jira.email"' $s):$(cat ~/.config/desk/jira-token)"; j="$(jq -r '."jira.site"' $s)/rest/api/2"
curl -s -w '\n%{http_code}\n' -u "$a" "$j/myself" | jq -R -r '(fromjson? | .displayName) // .' | tail -2
curl -s -u "$a" -G "$j/search/jql" --data-urlencode 'jql=assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC' -d 'fields=summary,status&maxResults=5' | jq -r '.issues[] | [.key, .fields.status.name, .fields.summary] | join("  ")'
```

`200` and their name: Jira is connected. Show them two or three of the tickets, and when none came, ask which project they work in. `401`: the email and the token do not go together, most often a token copied short or another email; ask for both again. Go by the first call only: Jira answers the search with `200` and no tickets for a wrong token too.

Read only: post, comment and change nothing while you check.

## 3b. A browser, when they test or look things up on websites

Offer it to a tester, and to anyone whose work is on web pages. It is a Chrome window of its own beside their browser, so their tabs stay theirs. They sign in there once, and it remembers them.

```bash
command -v google-chrome-stable playwright-cli || npm install -g @playwright/cli
setsid google-chrome-stable --remote-debugging-port=9377 --user-data-dir="$HOME/.local/share/desk-browser" --no-first-run about:blank >/dev/null 2>&1 &
sleep 3; playwright-cli -s=mine attach --cdp=http://127.0.0.1:9377
```

Start Chrome yourself and attach to it, as here, never with `playwright-cli open`: Google refuses to sign anyone in inside a browser that Playwright started.

- No Chrome here: only they can install it, as it takes their password. Give them this to run in their terminal, and go on after: `curl -fsSLO https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb && sudo apt install -y ./google-chrome-stable_current_amd64.deb`
- Ask whether they see the window. When there is none, this machine has no display for it: add `--headless=new`, and show them pictures. Nobody can sign in with Google then.
- Open the site they work on with `playwright-cli -s=mine goto <address>`, and let them sign in by themselves. Never type a password for them.
- When you are done, `playwright-cli -s=mine detach`, which leaves the window open.

## 4. Start the first piece of work

Offer the one ticket from the check that fits best, and ask whether to start it. When they agree, file it as an issue and start it, so its chat has the tools:

```bash
curl -s "http://127.0.0.1:8790/api/issues" --json '{"title": "<the ticket’s title>", "folder": "~/projects", "body": "<the ticket’s key and link>\n\n<what they asked for>"}'
curl -s -X POST "http://127.0.0.1:8790/api/issues/<slug>/start"
```

Give them the issue's link, and end with three lines: where new replies show (the Inbox), how to start another piece of work (New chat, then write what they want), and that `@setup` brings you back.

## Never

- Never ask for a password, and never take one, nor a cookie or a session copied from their browser. A sign-in happens on the tool's own page.
- Never connect a tool with someone else's account or token.
- Never tell them a tool is connected before step 3 answered.
