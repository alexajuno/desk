---
name: automation
description: How to make one of the user's agents act on its own when something happens or at a time - which trigger to pick (a push from the source, a script's call to desk's /say, or a timed check on a systemd timer as the last resort), how to write the check script and the timer, and the push sources already known. Use before creating or changing any scheduled job or automation, before writing a script that polls something, and whenever the user asks to be told, pinged or brought something when an event happens, even when "automation" is not said. Triggers include "new automation", "every morning check X and tell me", "tell me when", "let me know when", "notify me", "watch", "keep an eye on", "poll", "can we have a polling on X", "when someone writes on Slack", "check every N min", "what's scheduled", "list my scheduled jobs".
---

# Automations: push first, poll last

This skill caches what earlier chats learned about making the user's agents act on their own. Read it before writing any trigger, and add to it what you learn.

It exists because of what happened on 19 Oct. A chat answered "can we have a polling on slack for this?" with a Slack search every 5 minutes. Desk then held a live Slack connection (since removed), and `~/notes/agent-notes/slack-dm-and-mention-detection-rate-limits.md` had said "use push, not polling" since 26 Sep. The user: "polling every 5min? how about letting the slack pushes us?". They asked for this skill "to avoid the same problem".

## Where an automation lives

desk runs nothing on a schedule since 11 Nov: "schedule and running scripts, it's the machine's role right? so automation will be removed off desk entirely" (the user). An automation is a systemd user timer, its clock; a script, its check; and desk's `POST /api/agents/<agent>/say`, which starts a chat with the agent on what the script sends, its reply waiting in the Inbox (the desk skill shows the call). desk's part is only that chat.

`~/projects/automations/bin/agent-run` is the script for the usual case: it runs a check, skips the run when the check prints nothing, and sends the agent its instruction with what the check printed, or the check's failure, so the user hears of it. The sre timer uses it, in `~/projects/automations/systemd/agent-sre.{service,timer}`, linked into `~/.config/systemd/user/`; copy it for a new one. The automations repo took these from muse on 19 Nov, when muse was removed.

The user lists what is scheduled with `systemctl --user list-timers --all`, and reads one run with `journalctl --user -u <name>`. Run one now with `systemctl --user start <name>.service`.

## Pick the trigger, in this order

1. **The source pushes, and desk already listens.** Use what is there, and write nothing. See "Push sources desk has" below.
2. **The source can call a URL.** A git hook or the last line of a script can call `/api/agents/<agent>/say` with a `message` and a `from`, as `bin/mail-daily` does for the secretary. A webhook from outside has no way in since n8n and its tunnel left with muse on 19 Nov.
3. **The source mails the user.** mailhook turns a tool's notification mail into events as it lands; add a subscriber to it, and a parser when the tool has none. See "Push sources desk has" below.
4. **The source has a push API desk does not listen to yet** (Socket Mode, webhooks, a WebSocket, inotify on a file). Say so to the user, and offer to build the listener as an issue, before writing a poll.
5. **Nothing pushes.** Poll with a timer and a check, as below. Say in one line why nothing could push, so the user can correct you.

Before you pick, read the agent notes on the source (`grep -ril <source> ~/notes/agent-notes`). They record what was already checked about its push and its rate limits.

## Push sources desk has

- **Slack, the Ownego workspace: none since 22 Oct.** The user deleted the desk Slack app and its token, so nothing in Slack pushes into desk, and "tell me when X writes" has no automation: ask the user to paste the text, and do not poll Slack (see the slack skill).
- **Mail from tools, through mailhook, since 20 Nov.** `~/projects/mailhook`, a systemd user service, idles on Gmail and runs the subscribers in its `subscribers.toml` on each event from a tool's notification mail, now GitHub's (pull requests' reviews, comments, pushes and events, and CI runs, on repositories the user cannot add webhooks to). Its README says what a tool needs to be added, and what mail cannot cover, such as the user's own actions on GitHub. desk is its subscriber for GitHub: "tell me when the PR is approved" or "when CI fails" is a chat that follows the pull request as a thread (the desk skill's threads.md), which desk wakes on each review, comment, push, merge and CI run, with nothing to write.
- **Scripts that call `/say`.** `~/projects/automations/bin/mail-daily` (secretary, 08:00 on `muse-jobs.timer`, which kept its name).

When you find or build another push source, add it to this list with the date.

## When you must poll

- Choose the interval by how fast the source changes and how soon the user needs to hear, not by habit. Most sources change a few times a day, so `hourly` or a few fixed times usually does. Give the timer `Persistent=true`, so a time the laptop slept through runs on wake.
- The check prints only what is new since its last run, and nothing otherwise, because an empty output skips the run. Keep its place in `~/.local/state/muse/<name>`. On its first run, only record where it starts, so it never prints history.
- Exit non-zero with the reason on stderr when the source fails; `agent-run` passes it to the agent, which tells the user.
- Put the script in `~/projects/automations/bin`, and keep secrets in `pass` (the pass-secrets skill).
- Mind the source's rate limit.
- Give the service the `Environment=PATH=` line the other `agent-*.service` files have, since a timer's service has no login shell's PATH.

## Then

Link the two files, `systemctl --user daemon-reload`, `systemctl --user enable --now <name>.timer`, and run it once with `systemctl --user start <name>.service` to show it works, unless its check has side effects the user would not want twice. Then tell the user in one line which trigger you picked and why.
