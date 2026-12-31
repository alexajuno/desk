---
name: self-compact
description: Compacts the running Claude Code session on its own judgment and carries on by itself. Use without being asked in a long session when a piece of work is finished, more remains that you can do without the user and the next piece needs few of its details, and on "compact yourself", "compact and carry on" or "/self-compact". Not while the user is still discussing that piece, not when the turn ends on a question or your last report, and never from a subagent.
---

# Compact this session

Claude Code gives a session no way to run `/compact`, so desk sends it for you as your turn ends, then resumes you.

1. Keep what only the conversation holds somewhere it survives, if losing the exact words would hurt: a commit, a file, the task list. The summary drops tool output and reasoning.
2. Finish the tool calls you need, then run this, alone, as the last call of your turn:

   ```bash
   desk compact "<what the next piece is, and what the summary must keep for it>"
   ```

3. Do what it prints:
   - desk compacts this chat: end the turn in one line saying what comes next. desk then sends `/compact`, and a `<desk-push from="bin/compact">` message resumes you, with no word from the user. Carry on with the next piece, without repeating what you already did. When that message says it was not compacted, carry on all the same, and ask again after the next piece.
   - Not compacting, the context is short: carry on in this turn.
   - A line for the user to type, when the session runs in a terminal: give it to them if there is a reason to compact now, and otherwise carry on.

The user pressing Stop drops the compaction.
