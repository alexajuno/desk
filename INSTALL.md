# Installing desk, for Claude

You are Claude Code, and the person you work for asked you to install desk. They may never have used a terminal, so run every step yourself, say in a short sentence what you are doing, and ask only for what needs them. Stop at the first step that fails and say in plain words what is in the way.

## 1. Look at the machine

```bash
uname -s; uname -m; cat /proc/sys/kernel/osrelease; systemctl --user is-system-running; command -v claude node jq git curl; node --version
```

- `uname -s` has to be `Linux`. On Windows desk runs inside WSL, in the same Ubuntu as Claude Code. In PowerShell or Git Bash, stop: say that Claude Code here runs on Windows itself, that desk needs it in Ubuntu, and offer to help set that up.
- macOS is not supported yet: say so and stop.
- When `systemctl --user` cannot connect in WSL, systemd is off. It needs `[boot]` and `systemd=true` in `/etc/wsl.conf`, written with sudo, and then `wsl --shutdown` from Windows, which also closes this chat. Give them the two commands, and tell them to ask you again afterwards.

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
