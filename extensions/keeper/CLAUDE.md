# Keeper

An optional extension of desk's: a person's hours and money as one system, what happened, what was planned and what to decide. This repo is public. The code is here; the data, the budget and the words that sort a window are in `~/.local/share/keeper`, or in `KEEPER_DATA`, and nothing of them goes into code, a test, a commit or a picture. `engine/examples` holds a made-up person's budget, which a fresh install starts from and the tests run on.

It is resource allocation. A week is 168 hours, the scarce resource; the wage turns hours into money and money into hours. Every hour goes to one use: labour, which earns the wage; investment, which raises it later; leisure; sleep; other. Freedom is runway, savings over monthly spending, and "free at", 25 years of a chosen life's spending.

## The parts

- `web/` is its pages, drawn in desk's frame from the definition in `app.tsx` (desk's CLAUDE.md says how). It draws what `/api/keeper/...` says and does no sum of its own. `page.ts` keeps the last answers in memory, so a page opens on the last numbers and fresh ones follow.
- `extension.ts` puts the app in desk and the decision in the Inbox, and nothing in the window's bar, since keeper is an app of its own, and `engine.ts` runs the engine: started with desk, stopped with it, started again when it falls. `keeper.url` names another engine to use in its place.
- `engine/` is Python 3.11 or later, stdlib only: `events -> hub.py -> ledger <- budget <- decisions <- doors`. `ledger` is what happened, `budget` what was planned, `decisions` gives one pick each, and `doors` shows or records and works nothing out: `server.py`, the `keeper` command, and the pages' numbers. A part imports only parts to its left; `tests/test_layers.py` fails otherwise.
- `hub.py` takes events on stdin, a JSON object a line, and writes them down: phone and laptop use, phone notifications, bank transactions, calendar events. Whatever delivers them runs it; it ends with an error when it could not write, so that they are sent again.

## The database

`keeper.db`, SQLite, written by the server, the hub and the command at once.

- Go through `ledger/store.py`: `reading(path)` and `changing(path)`. A change is one transaction that takes its number inside it.
- `payment`, `told` and `notification` rows are never changed or deleted, and triggers refuse it. An undo is a row of its own. An answer, a price or an event taken out is marked `gone`.
- A new shape is a new entry in `MIGRATIONS` (`ledger/schema.py`), never a change to an old one.
- `copies/` gets a whole copy before the first change of a day and keeps 14. To go back, stop desk, put a copy in place of `keeper.db` and take away its `-wal` and `-shm`.
- `plan.toml` and `kinds.toml` are settings, so they stay files. `tokens.db` is counted from Claude's transcripts.

## Rules

- The user runs no command and edits nothing by hand: they tell the keeper agent, look at the page, or add on it, each with an undo. So a new part is done when a command gives it and the agent's prompt says when to run it.
- A decision speaks only when it has an answer, never as a reminder.
- Rough beats exact. Results round to what changes a decision, save in a question about a price, which says it exactly (`web/read.ts`, `priced`).
- A number is compared with an earlier one only when both were recorded whole, and what is missing is said once beside it.
- Few words, icons over text. A filter shows as chips until it is cleared. One card creates everything. The calendar has one scroll at most. A list can run for ever: it is sent in parts, grouped, with whole totals, and searched without accents.
- The calendar shows a measured block's category and nothing of what was in it, since many sessions run at once and no one of them names an hour. Opening the block lists everything that was in front during it, with minutes. What the user told and calendar events keep their own names.
- A key is written once, in `web/commands.tsx`.
- Left out on purpose: a "free hours" number, a card for each number, counts on the sidebar.

## Trying a change

- A test desk runs an engine of its own on a copy of the user's data, made as it starts, in its own data folder. It files into the test desk and writes nothing to the calendar.
- `python3 -m unittest discover -s extensions/keeper/engine/tests` with `KEEPER_DATA=/nonexistent`, so that no test can lean on the user's data. The pages' few tests run with `pnpm --filter web test`.
- By hand: `KEEPER_DATA=<a copy> extensions/keeper/engine/server.py --port <free>`, and `keeper.url` set to it.
