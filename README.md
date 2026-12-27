# rein

**Work with AI agents without losing track of what they're doing.**

rein keeps your work as issues. Each issue is one Markdown document, holding what you asked, the plan and the diagrams. It also has its own Claude Code chat, working in the issue's repo. You read the plan and follow the chat. When the work is done, you approve it from the issue.

![The issue list, grouped by priority, with sub-issues and labels](https://raw.githubusercontent.com/alexajuno/rein/main/docs/images/issues.png)

## One document per issue

What you asked goes in the Context, in your own words, and the agent writes the plan under it.

![An issue's document, with its context and plan](https://raw.githubusercontent.com/alexajuno/rein/main/docs/images/issue.png)

## A chat for every issue

Press Start, and a Claude Code session works the issue in its folder, on your own Claude settings, skills and rules. Run several at once. Their turns keep going when rein restarts, and the Inbox shows which chats need you.

## Approve, and it lands

When a chat finishes, it leaves the steps that land its work, such as a merge or a deploy. Approve runs them and marks the issue done, or keeps it in progress when the chat says more steps follow.

## Get started

```sh
npm install -g @alexajuno/rein
rein install
```

Then open http://127.0.0.1:8790. rein needs Node 24 and [Claude Code](https://claude.com/claude-code), and runs on Linux, and on Windows in WSL.

Or tell Claude Code, which sets up whatever is missing:

> Install rein for me with the steps in https://unpkg.com/@alexajuno/rein/INSTALL.md
