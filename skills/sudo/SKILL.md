---
name: sudo
description: Runs one command as root after the user approves it by typing their password into a window on their laptop, since an agent's Bash has no terminal and sudo there fails with "a password is required" or "a terminal is required". Use whenever a command needs sudo or root, such as installing, upgrading or removing a system package (pacman, yay), writing under /etc or managing a system service, and whenever a tool the task needs is missing and installing it is the straight way. Use it instead of working around the missing package, such as building it from source, fetching a stray binary or skipping the step. Not for anything that runs without root, such as a user service or a package in a project.
---

# Ask the user to run a command with sudo

```bash
desk sudo --why "sqlc generates this repo's queries" -- pacman -S --needed sqlc
```

Run it with the Bash tool's `run_in_background: true` and a `timeout` of 7200000, since it waits until the user has seen the window. Before ending your turn, say in one line what the window asks for and why. You are woken when the command has ended, with its output and exit code, and you carry on from there.

- Write `desk sudo` in place of `sudo`, with the exact command after `--`. A pipe or `&&` goes in as `-- bash -c '...'`, and the user reads all of it before approving, so keep it short.
- One approval is one command. Put what belongs together in it, such as two packages in one `pacman -S`.
- The window is a real terminal, so a program's own question, such as pacman's `[Y/n]`, is the user's to answer there. Add no `--noconfirm`.
- Exit 77 means nothing ran: the user closed the window, or sudo got no right password, which the message tells apart. Say what is left undone and do not ask again, nor reach the same end another way, unless they say so. Three failed passwords lock the account for ten minutes, the screen lock included.
- Never test it by opening a window and closing it at the password prompt, which sudo counts as a failed password.
- The password is the user's to type into that window. Never ask for it in the chat, and never read or type into the window.
- With no graphical session, as over SSH, it cannot ask. Give the user the command to run.
