# desk

**Work with AI agents without losing track of what they're doing.**

desk keeps your work as issues. Each issue is one Markdown document, holding what you asked, the plan and the diagrams. It also has its own Claude Code chat, working in the issue's repo. You read the plan and follow the chat. When the work is done, you approve it from the issue.

![The issue list, grouped by priority, with sub-issues and labels](https://raw.githubusercontent.com/alexajuno/desk/main/docs/images/issues.png)

## One document per issue

What you asked goes in the Context, in your own words, and the agent writes the plan under it. D2 diagrams draw right in the page, so a flow or an architecture reads at a glance.

![An issue's document, with its context, plan and diagram](https://raw.githubusercontent.com/alexajuno/desk/main/docs/images/issue.png)

## A chat for every issue

Press Start, and a Claude Code session works the issue in its folder, on your own Claude settings, skills and rules. Run several at once. Their turns keep going when desk restarts, and the Inbox shows which chats need you.

## Approve, and it lands

When a chat finishes, it leaves the steps that land its work, such as a merge or a deploy. Approve runs them and marks the issue done, or keeps it in progress when the chat says more steps follow.

## Follows your tickets

Attach a Jira ticket to a chat, and desk wakes the chat when someone comments or the ticket changes.

## Get started

```sh
npm install -g @alexajuno/desk
desk install
```

Then open http://127.0.0.1:8790. desk needs Node 24 and [Claude Code](https://claude.com/claude-code), and runs on Linux, and on Windows in WSL.

Or tell Claude Code, which sets up whatever is missing:

> Install desk from npm: @alexajuno/desk

Claude: the steps are in this package's [INSTALL.md](https://unpkg.com/@alexajuno/desk/INSTALL.md).
