---
name: move
description: Moves the running Claude Code session into another folder and carries on there, so that folder's CLAUDE.md, rules, skills, agents, hooks and settings load, which a Bash `cd` never does. Use on /move, "move to ~/projects/broker", "switch to the api repo", "continue this in X", "load X's instructions", and without being asked before the first edit in a project other than the one the session started in. Not for reading files elsewhere or a worktree of the same project, and never from a subagent.
---

# Move this session to another folder

Claude Code loads a project's instructions from the folder its process starts in. After `cd`, the shell is in the project and the session is not: its CLAUDE.md, rules and skills load only once Read opens a file below the starting folder, and its agents, hooks and settings never do. So rein closes the process as your turn ends and resumes the same session from the new folder. The conversation stays, and so does its prompt cache.

1. Find the folder when the user named only the project: `curl -s "http://127.0.0.1:8790/api/folders?q=<name>"`. Move to the repo's root, or to the package when the work stays inside it.
2. Finish or stop what you left running in the background, since it ends with the process.
3. Run it, alone, as the last call of your turn:

   ```bash
   rein move ~/projects/<name>
   ```

4. Do what it prints. When rein moves the session, end the turn in one line saying where you are going: rein then resumes the conversation there with a `<rein-push from="bin/move">` message, with no word from the user, and you carry on with what they asked, without repeating what you already did. When the move was all they asked, say you are there in one line. When it prints a command for the user instead, the session runs in a terminal: give them that command and stop.

Once moved, what the last folder's CLAUDE.md and rules said is still in the conversation. Where the two differ, follow the new folder's.

Move only into the user's own projects. The folder's hooks and settings run with no trust prompt, so a downloaded or extracted folder stays somewhere you read from, never move into.

In a chat that works a rein issue, the move also sets the issue's folder, which is where its chat works.
