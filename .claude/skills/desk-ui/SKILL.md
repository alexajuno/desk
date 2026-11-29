---
name: desk-ui
description: What desk's web app does with Linear's UI, screen by screen - what it adds that Linear has none of, where it chose otherwise on purpose, and where Linear's pieces live in its code - and how to check a UI change on a test desk. Read linear-ui first. Use whenever a session builds, styles or restyles anything in apps/web, such as a button, menu, panel, list row, the sidebar, a chat's head or composer, the right half, the phone layout, or any CSS in apps/web/src/styles, and whenever the user says a part of desk looks ugly, clunky or off. Also use after finishing such work, to change the lines it made untrue.
---

# desk's UI

desk copies Linear: "whatever linear does, clone exactly" (the user, 15 Oct). So read the `linear-ui` skill first: it says what Linear does, and how to read linear.app. If linear.app can't be reached, say so and stop rather than build from that skill's words, as it allows elsewhere. This file says what desk does with it, and each line is one of three kinds:

- **What desk adds**, where Linear has nothing to copy.
- **Where desk leaves Linear on purpose.** Don't "fix" these to match Linear. The user's words stand beside the ones a chat could undo in good faith.
- **Where Linear's piece lives here**, so you reuse it rather than build a second one.

Where they disagree, `desk-ui` beats `linear-ui`, and `apps/web/src/styles/desk.css`, which holds the numbers as they run, beats both. Neither skill holds Linear's exact sizes or colours: read those on linear.app, as `linear-ui` says how, and find desk's token with `grep -n measured apps/web/src/styles/*.css`, or by its value.

`.claude/rules/ui.md` holds what every change must obey, such as the colour variables and the screenshots. A colour, a role or a theme goes through the `theme-design` skill first, which measures it before the screenshots: Paper's first status colours passed contrast and still read as grey.

## The window

- A bar runs along the whole window's bottom, under the sidebar and the page (`frame/StatusBar.tsx`). Linear has none: "a bottom status bar like vs code" (the user, 1 Nov). It holds the ? at its left, where Linear keeps Help, and what holds for the whole account at its right. Your pick, 2 Nov, over a bar under the page only, which hid the ? with the sidebar.
- The bar's right end starts with Sessions, then holds one item per integration (pool, seat), each a chip with its name and then its statuses: "for each integration, there should be a single component and just statuses in it" (the user, 15 Nov). A new integration joins as one more item, never as loose numbers. An item that opens something is a button with no drop-down icon: Sessions opens the sessions with a turn running (`frame/sessionList.tsx`), seat's its profiles; pool's is a plain chip with its room. A number the integration has no reading for is left out, not shown as a dash.
- Sessions shows the sessions with a turn running as dots, not words: a 6px chat dot each (`Sessions` in `frame/StatusBar.tsx`), from the frame, so it needs no reading of its own and draws with pool stopped. Its popup lists them, each one line with its chat's dot, its title and how long since it was written to, and × to close it: "less wordings and more visual indicator" (the user, 15 Nov). Idle sessions and background work stay out, since the host closes an idle one within minutes and a chat shows its own background work: "just let subagents and backgroud work in the session they are" (the user, 29 Nov). desk's sessions are desk's list, never pool's: "i'm not sure if it's a good idea when something has dual responsibility" (the user, 29 Nov).
- pool's item shows its room alone, amber while a session waits for it and red on the brake (`Room` in `frame/StatusBar.tsx`).
- Place anything pinned to the window's bottom from `var(--status-bar-h)`, never from 0 or 8px. It is 0 on a phone.
- Show a status as one notice where it is always seen, never as a list among the rows around it.
- A toast sits at the bottom right: "bottom right corner" (the user, 29 Oct). It rises above a composer it would cover (`ui/toast.tsx`), so anything new pinned there must clear both.
- The sidebar has no teams, projects or Workspace section: an issue's labels took their place on 17 Nov, which the Issues list filters and groups by ("for a personal workspace, i don't think teams and projects are a good idea", the user). Automations is on its address, with no row or tab: "remove automation tab" (the user, 28 Oct).
- The sidebar is a rail of icons in its middle, and the page reaches out to the current one as a bridge: its fill and edge run round the icon and flare back into the page's edge, sliding from icon to icon (`Bridge` in `frame/Sidebar.tsx`), never Linear's filled row. "i'm imagingin about a hole connects between the sidebar and the main page" (the user, 17 Nov); your pick, over a hollow in the page's edge and an accent line on it.
- The Chats page's row takes keys while it has the focus: P pins, R renames, Delete deletes, and a key with no action says why in a toast rather than reaching the issue open beside it (`chatKey` in `lists/ChatsPage.tsx`).
- A page holds the splash until it can draw whole. Anything new that waits for data holds it with `useSplash`, and must not glide or fade in under it (`splashUp`, both in `app/splash.ts`).
- desk's plain `button` has no ring, unlike its filled controls, and hasn't been measured again since Linear's rings were found on `::after`. Measure one of Linear's and fix it when you next touch buttons.
- Copy a Linear key from Linear's own Ctrl / panel, never from memory.
- Linear's pieces: menus are `.menu` (`ui/menu.tsx`), the command menu `.menu.command` (`frame/open.tsx`), toasts `ui/toast.tsx`, the date picker `ui/datepicker.tsx`, the label picker as an issue's labels menu (`issues/labels.ts`), a link in a document `editor/links.ts`, and a name or description edited where it is shown `Title` and `Description`.

## The pages

- There is one search, a box over the page you are on, with a tab per kind and Chats first, not Linear's search page (`search/SearchBox.tsx`): "wanna search for sessions, usually the most" (the user, 1 Nov).
- An issue's labels are its chips, `key:value`, each with its coloured dot and opening the labels menu, Linear's label picker: the issue's ticked, the others in use offered, `key:value` typed offered to add. The selection bar and a selected row's right-click open the same menu for every selected issue. A row in a list shows them as Linear's label pills at its right end, before the date, the value alone with `key:value` in the tooltip (`LabelChips` in `issues/Tree.tsx`). A label's dot is one of Linear's 8 label colours, picked by its text (`hue` in `issues/labels.ts`), so it is the same on every row and page; desk keeps no colour per label.
- An issue's action row, over Properties, adds Open chat, and ends in the step (Start, Approve), the one primary button (`Actions` in `issues/IssueView.tsx`).
- An issue has no "7 / 187" walker: "i find myself not using that at all" (the user, 28 Oct). The user walks issues through the Inbox.
- I is Open chat, a key Linear doesn't have.
- Where no top bar names an issue's parents, as in a chat's Issue tab or the Inbox, a line over its title does (`.issue-parents`).
- Events (`/events`, `events/EventsPage.tsx`) is the company's event log on one page, newest first, each row opening the issue, project or team it is about, with Filter's Team, Role and Kind as the Inbox has them: worked out in the app (`events/listing.ts`), its words in the address (`role` and `kind` are in `WORDS` in `lists/view.ts`). Linear has no such page; the user asked for it to see what runs without opening each role: "i also need to be able to jump to any session/agent chat to check and learn how is it doing" (the user, 12 Nov).
- A Slack or mail thread's row in the Inbox leads with who wrote it, as Linear's person avatar does, with a badge for where (`ThreadRow` in `inbox/InboxPage.tsx`). Your pick, 2 Nov. It opens in a column the composer's width, not an issue's page (`inbox/Thread.tsx`), on what's new since you last opened it, at the column's foot by the box, the rest folded into one pill: "probably i just need to see the current msg" (the user, 16 Nov). What it is and Open in Slack sit in the Inbox's top bar, never in a head of the pane's, which would scroll away. Where the box sends, Slack or Claude, is a two-icon toggle in its foot with no words on it, Tab flipping it: "icon only. as a toggle style" (the user, 16 Nov).
- A diagram is drawn with Linear's look in `look()` in `apps/server/src/render.ts`, once for each palette and mode, its greys taken from that theme's tokens in hex, since d2 takes no CSS variables. A new palette adds its greys there and its class to the `.d2` rule in `desk.css`.

## The chat

- A chat with no issue, at `/sessions/<id>`, runs as the user's `claude` does and is drawn by the chat's own view (`ChatView` in `sessions/Dock.tsx`, around which `harness/SessionPage.tsx` is only the page), its keys included: "what i want is just the bare claude harness, not removing all visual effect" (the user, 25 Nov, when it had a plain drawing of its own). Bare is about what the session runs on, so never give it a second, plainer drawing. Only its model chip differs: a label with no menu, since `/model` and `/effort` typed there go to Claude Code as typed (`harness/SessionPage.tsx`). What finds a chat by `.dock` in the page finds it by `.harness` too.
- An issue's chat is one screen: "i don't like the plan and issue as a separate panel... all could be on a single screen" (the user, 28 Oct). Something to read beside a chat is a view of it or a card in it, never a panel over it. Before drawing a sheet or a modal over a screen, ask whether it is another view of the same thing. One you do draw to read in takes most of the window, not a form's size.
- Add nothing to the chat's head without taking something out: "the header in chat interface looks kinda tight" (the user, 28 Oct). It holds the issue's status, its title, the chat's tabs and the next step (`ChatHead` in `sessions/Dock.tsx`).
- Whether the chat is working shows in the chat, not in its head.
- Put an action where it belongs. What switches the chat's tabs goes in the head, not the composer: "having these icons in composer doesn't sound valid" (the user, 1 Nov). What holds for the whole account goes in the window's bar, and what holds for this chat in the composer's foot.
- A number shown outright is a ring and its percent after a grey word, in black and white (`Gauge` in `sessions/Dock.tsx`): "coloring is bad. usually we should use black and white" (the user, 1 Nov).
- The chip's menu says what changing model costs as a number on each other model, never as a warning or a confirm (`runsMenu` in `sessions/models.ts`): "i kinda hate the warning stuff. just gimme the number" (the user, 17 Oct).
- The chat's composer types into an editor, not a textarea (`sessions/ComposerInput.tsx`), so that `code` turns into code as the closing backtick goes in, drawn as a sent message's, as Slack's composer does: "we just need sth like slack" (the user, 11 Nov). It holds lines and inline code only, and gives the composer its text with the backticks in, which is what it sends. Don't go back to a layer under a textarea: it can't drop the backticks or change the font without moving the caret. How code behaves in it, the backticks, the caret at a box's edges and the keys there, is Linear's code mark cloned whole in `editor/code.ts`, which the description editor shares: after several fixes of desk's own at those edges, "can we just clone linear's?" (the user, 17 Nov). Change it there, from Linear's bundle, not with keys of the composer's own.
- A file pasted or dropped into the composer shows at once, an image from the file itself, dimmed under a spinner while it is shrunk and read for sending, and a message sent meanwhile waits for it (`Attached` in `sessions/Dock.tsx`). Never hold the thumbnail back until the read is done: "we need to fix this, either making it faster or having loading effect" (the user, 11 Nov).
- The composer's chip is claude.ai's, the model and then its effort dimmer with no "·" (`.runs .effort`), and the menu has one Effort row that opens the efforts. The effort goes first when the bar is narrow (a container under 480px, a new chat on a phone), so the chip never pushes Send out. Your pick, 8 Nov, after the first try took the effort off the chip: "effort should still be in the composer bar", "claude.ai still shows the effort" (the user, 8 Nov).
- A chat's task list, built from its own task calls, shows whole above the composer until every task is done, and again in an issue chat's Progress tab (`issues/Progress.tsx`). It is drawn as claude.ai draws a Claude Code session's plan, cloned from its bundle: a mark on every step (a check, a spinner, a dashed ring), never a rail with one knob, which the user found "not that feel good" (28 Nov): "just clone claude web behavior here and abandon the custom steps with whatever (e.g. the diagrams) within it" (the user, 21 Nov). Its colours are desk's roles, not claude.ai's. The chat leaves the task tools' calls out, as claude.ai does. A list too long to show whole says how many steps are above and how many are left, as plain words, with no toggle.
- A chat lets go of its end only when you scroll up, since a chat opened cold grows as its pictures load. Then it shows Jump to latest (`.jump-latest`). Your pick, 31 Oct.
- A chat with 5 or more of your messages has ChatGPT's table of contents: a rail on its right edge, left of the scrollbar's room, a bar per message, the one being read dark, listing them while the mouse is on it, and `{` `}` step through them (`sessions/ChatNav.tsx`). A compaction is a gap on the rail and a line in the list. The app gets a chat whole, never its last few hundred items, so every message is there to jump to: "i think just send all" (the user, 15 Nov).
- Each message has claude.ai's Copy under it and its time beside it, since Linear has neither (`CopyMessage`, `.msg-time`).
- The threads a chat follows are listed on its Issue tab, each with a switch that stops it waking the chat (`issues/Threads.tsx`), not on the thread's card: "it's likely would be in the session's title dropdown" (the user, 5 Nov). Closing the issue switches them off.
- Claude's own commands are drawn in the chat as a terminal shows them, not copied into a tab (`Command` in `sessions/Dock.tsx`). Your pick, 31 Oct.

## The chat's tabs

- An issue's chat has tabs: Chat, Progress, Changes and Issue, the issue's page without its Open chat (`sessions/Half.tsx`, `store/dock.ts`). One shows at a time, in the chat's place under its head, at any width: "tab switching between chat and steps and changes and i also wanna move issue detail there to be a tab" (the user, 17 Nov). They took the place of a right half beside the chat and of the issue's details under a ⌄ in its head. A chat with no issue has none.
- The tabs are icon buttons at the head's right, the one shown lit, each named in its tooltip with its keys, not Linear's pills on a bar of their own: "icons like curently only, and give it shortcuts probably", "a single header bar is enough already", "we don't clone linear for this one though" (the user, 17 Nov). The tabs have no head of their own: give an action one control, where it is seen first.
- 1 to 4 pick a tab out of a text box, as Linear's project page does for its tabs; Ctrl ⇧ L, Ctrl ⇧ S and Ctrl ⇧ G pick the chat, the Progress and the changes from the composer too (`Frame.tsx`). Chrome keeps Ctrl Tab and Ctrl PgUp/PgDn from a page, so there is no next-tab key.
- desk has no Browser, since 8 Nov. The web app, the phone's included, leaves Ctrl ⇧ B to the browser it runs in: "likely we’ll just abandon chrome in web app" (the user, 1 Nov).
- Changes is Linear's Diff view (`sessions/Changes.tsx`): a bar with Files, a step filter as Linear's Commit filter (All steps, Since you last looked, one step, by its title with no number: each step is a commit on the branch, by its subject) and its arrows, a file list, and a card per file with Reviewed. The file list is a tree of the files' folders, not Linear's flat list, scrolling by itself beside the cards, which follow its order: "currently diff are not organized in dir tree. looks at it, it's a total mess" (the user, 17 Nov). It draws a plain line down an open folder, not elbows, which on every row of a long list are noise (`FileTree`). Each file shows once across all steps, because "between steps, the same file can be changed... in the end, it's still require to read the whole code change" (the user, 11 Nov). It opens on All steps. A Reviewed tick is kept by the file's blob, so a later step that changes the file unticks it (`reviews.ts`).
- Commenting on a diff's lines is GitHub's: "clone github's comment system" (the user, 28 Oct). The comment box is the chat's own `.composer`, not a new component. A comment stays on its lines as a thread (`sessions/Threads.tsx`), Pending until Submit review in the Changes bar sends them all, and the chat draws the review and Claude's answers as cards (`sessions/ReviewCards.tsx`), so an answer shows in both places: "for now, i want it to be in both" (the user, 16 Nov). Drop the chat's copy only when the user says the thread alone works.

## The phone

Up to 640px (`styles/phone.css`). Linear's phone app is native, so none of this is measured: it uses desk's own heights and tokens.

- The page and a chat fill the screen above the bottom tabs (`frame/Tabs.tsx`): Inbox, Issues and Chats, only links. New chat is the + at the Chats bar's end (`lists/ChatsPage.tsx`), at every width: a fourth tab for it "is weird in the design", "maybe in chats tab should have a new chat button?" (the user, 29 Nov). There is no bar, so the ? is at the sidebar's foot (`.side-foot`) and the model menu holds the account's numbers.
- A row with more than a name wraps its chips onto a second line rather than running off the edge.
- The composer's foot is full. A new chat's folder chip shrinks first, so check any chip added there on a new chat at 412px.
- Buttons beside a text box keep its focus, with `onMouseDown` preventDefault as on `.composer-foot`. Otherwise the tap takes focus and the layout moves before the click lands. Test with `tap()` while typing, since a mouse click shows none of it.
- Under 770px the Inbox shows its list or its open row, chosen by the kind of pane open (the `:has()` list in `desk.css`). A new kind of pane joins that list. After touching the phone layout, walk every way into a chat at 412px: an Inbox row, the drawer, an issue's Open chat, an automation's run, an address, New chat, and the pill.
- Above the tabs sits a left chat's pill (`frame/Corner.tsx`). Check the foot of any new pane with that pill showing, so it doesn't cover a send button.
- A long chat's rail is a "14 of 41" pill above the composer on the phone, with Jump to latest moved to its left, which opens your messages as a sheet with Find (`NavPill` in `sessions/ChatNav.tsx`).

## Checking

`.claude/rules/ui.md` says what to screenshot. Run the branch on a test desk as CLAUDE.md says, and read computed values in the agents' Chrome through the `chrome` skill.

- Before styling a class, grep it across `apps/web/src`, and name a new component's classes after it (`plan-step`, not `step`), since a shared name restyles whatever else carries it.
- A value measured on linear.app goes in `desk.css`, with `getComputedStyle`'s `lch(L C H)` written `lch(L% C H)`: reuse a token with the same value if one exists, and put a comment above the block saying what was measured, on which page and date, and in which themes.
- `localStorage.theme` beats an emulated scheme, and `localStorage.palette` picks Paper over Linear. Set them, reload, and take them out again when done.
- Wait for the page's data before reading: some controls appear only once a list has loaded.
- Work only in your own tab. Vimium there takes `/`, `f` and Esc before desk does, X closes the tab and T opens one, so open a page by its address and send such keys with `dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))`.
- That Chrome reports `hover: none`, so it shows what a phone always shows. Delete that `@media` rule in the page before checking a control that waits for the mouse.
- Check a phone change at 412x891, the user's Galaxy A56, with `isMobile` and `hasTouch` on, and again at 412x540 for the keyboard.
- Check `devicePixelRatio` is 2 before reading a ring or a border.
- Try long text, big images and narrow bars.
- The browser only saves under the folder the session started in. Save screenshots there, copy what you show into the issue's folder, and delete the rest from `.playwright-mcp`.

## Keeping it true

When you finish UI work, on the same branch:

- Go to the line for what you changed and change it. Add a line only if its screen has none.
- Take out what is no longer true.
- A new line says what to do or what never to do, and why. If a chat can read it from the code in one grep, write only where the code is.
- Don't date a line, except a pick of the user's a chat could undo in good faith, with the user's words. A bare letter isn't a reason: write "Your pick" and the date.
- What lasts about Linear goes in `linear-ui`, in general words. What one Linear page shows today is read on linear.app, and goes in `desk.css`, or here, only where desk's build leans on it.
