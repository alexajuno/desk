# desk: a repo's stack

A repo whose main checkout holds `.claude/desk-stack.json`, such as genai-api, has one stack, where its checks run, in the main checkout, one at a time: ask desk for a check of a worktree, which needs nothing installed. The file names the checks: genai-api's are Pint, which fixes what it can, PHPStan and the TIA tests. desk checks the worktree's code as it stands when the check starts, uncommitted files included, behind any check before it on the same stack, then messages the chat which commit it checked, what passed and what failed, with the failures' lines and the whole output's path, at once or after your turn; files a check changed, such as Pint's fixes, are back in the worktree, for you to commit, or in a patch the message names when you edited those lines since. The result wakes the chat, so there is nothing to poll. DELETE leaves the line, or stops a check that runs. `GET /api/stacks` shows who runs and who waits.

```bash
curl -s "http://127.0.0.1:8790/api/issues/<slug>/check" --json '{"worktree": "<the worktree’s folder>"}'
curl -s "http://127.0.0.1:8790/api/issues/<slug>/check" -X DELETE
curl -s "http://127.0.0.1:8790/api/stacks"
```
