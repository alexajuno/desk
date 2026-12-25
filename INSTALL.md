# Installing desk, for Claude

You are Claude Code, and the person you work for asked you to install desk. They may never have used a terminal, so run every step yourself, say in a short sentence what you are doing, and ask only for what needs them. Stop at the first step that fails and say in plain words what is in the way.

## 1. Look at the machine

```bash
uname -s; uname -m; cat /proc/sys/kernel/osrelease; systemctl --user is-system-running; command -v claude node jq git curl; node --version
```

- `uname -s` has to be `Linux`. On Windows, in PowerShell or Git Bash, npm refuses the package (`EBADPLATFORM`): do the part below first, then every step from here on in Ubuntu.
- macOS is not supported yet: say so and stop.
- When `systemctl --user` cannot connect in WSL, systemd is off. It needs `[boot]` and `systemd=true` in `/etc/wsl.conf`, written with sudo, and then `wsl --shutdown` from Windows, which also closes this chat. Give them the two commands, and tell them to ask you again afterwards.

## On Windows first: Ubuntu, with a Claude Code of its own

desk runs in Ubuntu inside Windows (WSL), and so does the Claude Code it works with. Theirs on Windows stays as it is. It takes one Yes on a Windows prompt and one restart, which closes this chat: before it, tell them to open `claude --continue` in the same folder afterwards and ask you to carry on. This shows how far it is:

```powershell
$env:WSL_UTF8 = 1; wsl --status; wsl --list --verbose
```

Where WSL is missing, tell them to choose Yes, run this, and have them restart. An administrator's password they do not have is a reason to stop.

```powershell
Start-Process wsl -Verb RunAs -Wait -ArgumentList '--install','--no-distribution'
```

Where there is no Ubuntu of version 2, this makes one that asks nothing. `whoami` has to say `me`. `0x80370102` means virtualization is off in the computer's BIOS: say so and stop.

```powershell
New-Item -ItemType Directory -Force "$HOME\.cloud-init" | Out-Null
@'
#cloud-config
users:
- name: me
  groups: [adm, sudo, plugdev]
  shell: /bin/bash
write_files:
- path: /etc/wsl.conf
  append: true
  content: |
    [user]
    default=me
packages: [git, curl]
'@ | Set-Content -Encoding ascii "$HOME\.cloud-init\Ubuntu-24.04.user-data"
wsl --install -d Ubuntu-24.04 --no-launch
wsl -d Ubuntu-24.04 -u root -- cloud-init status --wait
wsl --terminate Ubuntu-24.04
wsl -d Ubuntu-24.04 -- whoami
```

Then run each bash block of these steps from a file with LF line endings, `wsl -d Ubuntu-24.04 -- bash -l <its path under /mnt/c>`, so that no shell in between changes it, and what needs root with `wsl -d Ubuntu-24.04 -u root --`, which asks for no password. Install Claude Code there, `curl -fsSL https://claude.ai/install.sh | bash`, and have them open Ubuntu from the Start menu, type `claude` and sign in. Where their company hands out the Claude account with a tool of its own, that tool goes into Ubuntu too, by the company's steps for Linux. Never copy the sign-in over from Windows, since the two copies would sign each other out. `claude -p "Say OK"` has to answer there before you go on.

## 2. Node 24 and jq, without a password

Skip what is there already: Node has to be 24 or newer.

```bash
set -e
mkdir -p ~/.local/bin ~/.local/share/desk-node; cd "$(mktemp -d)"
case $(uname -m) in x86_64) n=x64 j=amd64 ;; aarch64) n=arm64 j=arm64 ;; esac
curl -fsSLO https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt
f=$(grep -oE "node-v[0-9.]+-linux-$n\.tar\.gz" SHASUMS256.txt | head -1)
curl -fsSLO "https://nodejs.org/dist/latest-v24.x/$f"
grep " $f\$" SHASUMS256.txt | sha256sum -c -
tar -xzf "$f" -C ~/.local/share/desk-node --strip-components 1
curl -fsSL -o ~/.local/bin/jq "https://github.com/jqlang/jq/releases/download/jq-1.8.2/jq-linux-$j"; chmod +x ~/.local/bin/jq
```

`git` and `curl` come with Ubuntu. When one is missing, it takes `sudo apt install`, which only they can run.

## 3. desk

```bash
export PATH="$HOME/.local/share/desk-node/bin:$HOME/.local/bin:$PATH"
npm install -g @alexajuno/desk
desk install
ln -sf "$(command -v desk)" ~/.local/bin/desk
```

Leave the first folder out of `PATH` when Node was there already. When npm may not write to its folder, add `--prefix ~/.local` to the install.

`desk install` runs desk in the background, gives Claude Code desk's skills and its `setup` agent, and in WSL also starts desk with Windows and puts a shortcut on the desktop. It changes nothing else in `~/.claude`.

## 4. Check, then hand over

```bash
for i in $(seq 20); do curl -fsS http://127.0.0.1:8790/version && break; sleep 1; done
curl -fsS http://127.0.0.1:8790/api/agents/setup/say --json '{"message": "This desk is new, and this is the first time it is opened. Greet them in <their language> and get them started.", "from": "desk install"}'
```

When `/version` does not answer, read `journalctl --user -u desk -n 30` and fix what it says.

Then tell them it is ready: open http://127.0.0.1:8790, or the desk shortcut on the desktop, where the setup agent's hello waits in the Inbox.

## Updating or removing it later

```bash
export PATH="$HOME/.local/share/desk-node/bin:$HOME/.local/bin:$PATH"
npm install -g @alexajuno/desk && systemctl --user restart desk
```

`desk uninstall` takes desk off again and leaves their issues in `~/.local/share/desk`.
