---
name: desk
description: The rest of desk's API, beyond the desk rule every session loads (~/.claude/rules/desk.md): the Jira tickets and pull requests a chat follows and their wakes (threads.md), a repo's stack and /check (stack.md), and closing settings, agents, automations and the Inbox (more.md). Use whenever the user types /desk, a chat's first message holds a <desk-thread> block, a chat follows or drops a Jira ticket or pull request, or an automation is set up ("every morning check X and tell me", "new automation").
---

# desk

The calls for issues, and when a chat files one, are in the desk rule, already loaded. The rest is in files beside this one: read the one you need before its first call.

- [threads.md](threads.md): the Jira tickets and pull requests a chat follows, and the wakes a thread's new messages bring.
- [stack.md](stack.md): a repo's stack, where a repo with `.claude/desk-stack.json` runs its checks (`/check`).
- [more.md](more.md): closing settings and the other settings, agents and automations and the Inbox, and what wakes cost.
