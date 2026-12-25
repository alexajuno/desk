---
name: sudo
description: Runs one command as root once the user's face or password lets it through, at once when the camera sees them and otherwise after they type their password into a terminal block desk shows in this chat, since an agent's Bash has no terminal and a plain sudo there fails with "a password is required" or "a terminal is required" when the camera does not see them. Use whenever a command needs sudo or root, such as installing, upgrading or removing a system package (pacman, yay), writing under /etc or managing a system service, and whenever a tool the task needs is missing and installing it is the straight way. Use it instead of working around the missing package, such as building it from source, fetching a stray binary or skipping the step. Not for anything that runs without root, such as a user service or a package in a project.
---

# Ask the user to run a command with sudo

```bash
desk sudo --why "sqlc generates this repo's queries" -- pacman -S --needed --noconfirm sqlc
```

Run it with the Bash tool's `run_in_background: true` and a `timeout` of 7200000, since it can wait until the user answers. The camera looks for them first, and seeing them runs the command at once, with no click. Otherwise the block shows the command, the `--why` and the folder, and waits for their password, then shows the command's output as it runs. So end your turn with one line that says what you asked to run. You are woken when the command has ended, with its output and exit code, and you carry on from there.

- Write `desk sudo` in place of `sudo`, with the exact command after `--`, and never a plain `sudo`, which shows the user no block to type into or refuse. A pipe or `&&` goes in as `-- bash -c '...'`, and the user reads all of it in the block or in the line the chat keeps, so keep it short.
- One `desk sudo` is one command. Put what belongs together in it, such as two packages in one `pacman -S`.
- The command gets no terminal and no input, so it can ask nothing: pass its flag for that, such as pacman's `--noconfirm`, and put in `--why` what the user would have wanted to be asked, such as a package it removes.
- `makepkg` and `yay` do not run as root. Build an AUR package as the user, with `makepkg`, and install the file it made with `desk sudo -- pacman -U --noconfirm <file>`.
- Exit 77 means nothing ran, and the message says why. When the user refused, say what is left undone and do not ask again, nor reach the same end another way, unless they say so.
- The password is the user's to type into the block. Never ask for it in the chat, and never read or type into the block. A wrong one counts against the account, and three lock it for ten minutes, the screen lock included, so never try it out with a made-up password.
- It asks only in a chat desk runs, and takes the password only in desk on the laptop, not on the phone, where the user can still refuse. In a `claude` in a terminal, give the user the command to run.
