# rein's UI

rein's look lives in its code. From 3 to 13 Dec 2026 it was designed in Penpot and the CSS copied it; on 13 Dec the user moved design back into the code: "let's abandon penpot and drawing mockups and screens in code instead". A UI change is mocked up in rein's own code on a test copy before it is built, as the `ui-mockup` skill says, which also holds the rules every app's UI obeys. rein copies Linear, "whatever linear does, clone exactly" (the user, 15 Oct), so read how a piece looks and behaves on linear.app itself, never from memory; what rein does otherwise on purpose is in its code and under Turned down below. Linear's is rein's only palette, taken from luic (27 Dec 2026: "linear as the only one, using luic", the user). `theme-design` measures a new colour. The Penpot boards drawn before then (project rein, file `Design system`) are history; where one differs from the code, the code wins.

rein uses StyleX for both (13 Dec: "we need base token, assets and everything within the codebase", "about desk, uses stylex", the user): its tokens are StyleX vars and its components StyleX components, and the global stylesheets written before it only shrink.

## Where each thing lives

- **Tokens**: luic's (`luic/tokens.stylex`: `color`, `shadow`, `type`, `radius`, `size`, `space`, `motion`, `part`), Linear's, dark as the defaults and light in the `luic/luic.css` that `main.tsx` imports. Each is keyed by its CSS name, which `stylex.defineVars` keeps as the variable's name when it starts with `--`, so a StyleX style reads one as `color["--text-1"]` and a CSS rule as `var(--text-1)`. rein's own, in `apps/web/src/ui/tokens.stylex.ts` (`reinColor`, `reinPart`), are only those luic has no name for and that differ between light and dark or are used in several places, the light values under `:root[data-theme=light]` in `styles/rein.css`. rein's override of a luic token goes under `:root[data-theme]`, which wins over luic's.
- **Light and dark**: the system's, from `luic/theme`'s `watchTheme`; `localStorage.theme` pins one, for a test. `index.html` sets `html[data-theme]` before the first paint, and once drops a theme or palette that rein's old settings left in a browser (`localStorage.themeReset`).
- **Components**: luic (`~/projects/luic`, rein's parts as a public library, pinned in `pnpm-lock.yaml`) and `apps/web/src/ui/`; between them every part rein draws, StyleX since 13 Dec. A part luic has is imported from `"luic"`, and a change to it is made there, pushed, and taken by moving luic's commit in the lockfile. The parts: `Button` (default, primary or ghost; sm, md or lg; an icon) and `IconButton` (xs, sm or md; square or round; on, for a toggle; its label is its name and tooltip), then the rest a button, row, chip, field, pill, fold, bar, menu or overlay is made of (`QuietButton`, `BarButton`, `RoundButton`, `TreeRow`, `FilterChip`, `TextField`, `CommandInput`, `Switch`, `FoldHead`, `ComposerFrame`, `LiveDot`, `StatusItem`, `SettingRow`, `toast` and `ToastHost`…).
- **rein's side of luic**: `main.tsx` gives luic rein's router link (`LinkAs`) and rein's icons once (`setIcons`), so no part takes an icon as a prop. A new icon is one of Linear's, all of which are in `luic/linear`. A file in `ui/` with a luic part's name holds only what rein alone knows: class names code looks for and the router's addresses (`Row`, `Side`, `Page`), the menu's looks by name and its layer (`menu.tsx`), a narrower confirm, the editing flag (`Title`), who said a comment (`Thread`) and an issue link's title (`tooltip.ts`).
- **rein's own**: `FromCard` (what someone other than Claude said in a chat: a thread's message, an agent's report), `CodeBlock` (its Copy and Run are markdown's buttons), `viewer.ts` (luic's `Viewer` draws image addresses only, and rein's walks the page's diagrams and ties into Back) and `folds.ts`. The icons and marks are in `ui/icons.tsx` (`GLYPH`, `StateIcon`, `PrioIcon`, `prGlyph`, the brand marks). A part only one page draws stays in that page's file, as StyleX.
- **The Design page**, `/design` (Go to design in the command menu): every token with its value in light or dark as the page is, every icon and mark by its export's name, every component in each of its variants. Look there before building, in light and in dark. It reads the token groups, so a token added shows by itself; a new component adds its rows there.
- **What stays in stylesheets**: `styles/`, only what no component can hold. `rein.css` the page's base rules, the splash, and the plain `button` and `input[type=text]` rules, the floor that a component with no `data-ui` and the buttons built outside React (a code block's Copy and Run, a diagram's, the viewer's) build on, the font faces, and rein's light values; `prose.css` markdown's output in a reply or a document, the editor's content and the rest of the HTML React does not draw; `dock.css` the view transitions and the chat's scroll and entrance rules; and `phone.css` the splash on a phone.

## Building UI

- New UI is StyleX: `stylex.create` in the component's own file, reading the tokens, never a new rule in `styles/*.css`.
- A part `ui/` or luic has is that component, used and not restyled. A kind or size it lacks goes in as a prop on it, and onto the Design page. A caller sets only where it sits (margin, position, flex, a reveal on hover), through `xstyle` or a class of its own, which also stays as a hook for code that finds the element, as the menus anchoring on `.filter-open` do.
- A new part is broken into the parts it is made of first, smallest first: an icon, a button, a label; a row of them; a card of rows. Each part `ui/` has is that component, and only what is left is new, often only the way the parts sit together. A part drawn the same way in a second place moves into `ui/`.
- Moving a part from the stylesheets to a component takes its rules out in the same change, keeping only its layout under its class. StyleX writes its rules at three IDs of specificity (`:not(#\#)` three times, as `useCSSLayers` is off, since a layered rule loses to every unlayered one), so a component's own styles beat any class rule, and a state that used a class rule becomes an `xstyle`. The global `button` rules skip a component's button by its `data-ui`.

- An element keeps a class only as a hook, for code that finds it (`querySelector`, `closest`) or for a stylesheet that stays: `sx("hook", s.part, on && s.on)` from `ui/sx.ts` gives both, and `cls(s.part)` a className for DOM built outside React (`ui/tooltip.ts`, `ui/viewer.ts`). An element no code finds has no class.
- The phone and the other screens are `luic/media.stylex`'s consts, with `reinMedia.narrow` in `ui/media.stylex.ts`, `{ default: 8, [media.phone]: 0 }`; a container query is written out in the condition, `"@container (max-width: 700px)"`. A part that changes with its ancestor's state reads it with `stylex.when.ancestor(":hover")`, the ancestor carrying `stylex.defaultMarker()`, or takes the state as a prop.
- HTML that React does not draw keeps its rules in a stylesheet, under the class of the element holding it: markdown's output in a reply or a document, the editor's content, a third party's DOM, `index.html`'s splash, the view transitions. So do the page's base rules (`html`, `body`, scrollbars, selection).

## Rules every UI change obeys

- No colour in a rule, a component or an SVG: a rule reads a role, or a component token that defaults to one; icons take theirs through `style={{ color: "var(--…)" }}`. `pnpm --filter web check` runs `scripts/check-ui.ts`, which fails on a colour written out anywhere but a token's default in `ui/tokens.stylex.ts` or a `:root` block; in a `.ts` or `.tsx` line that cannot take a variable, such as a meta tag's, a `colour-ok` comment says why.
- rein's hand-made UI only shrinks. The same check counts, per file, the `<button>` and `<input>` elements written out of `ui/`, the CSS rules, and the corners, weights and times written out rather than read from a token, against `scripts/check-ui-counts.json`. A count that grows fails. A count that drops fails too until the change records it with `pnpm --filter web check:ui --update`, which only lowers. A fix that truly needs another rule in a stylesheet raises its number by hand in the same commit and says why there.
- Colours come in two layers: the roles, and the component tokens (`--bg-tip`, `--btn-hover`, `--state-done`…), each a role by default or the value Linear measured. Pick the role by what the element is:

| Element | Role |
|---|---|
| Window behind the panels | `--bg-app` |
| The inset panel, a page's content | `--bg-panel` |
| Card, menu, popover, tooltip, modal | `--bg-raised` |
| Row or item under the mouse | `--bg-hover` |
| Current item, pressed or open | `--bg-active` |
| Selected rows | `--selection` |
| Faint divider, firm edge, strongest edge | `--border-1`, `--border-2`, `--border-3` |
| Titles and names | `--text-1` |
| Body | `--text-2` |
| Meta: dates, counts, secondary icons | `--text-3` |
| Hints and placeholders, disabled | `--text-4`, `--text-5` |
| Primary button, focus, the current thing; text on it | `--accent`, `--accent-hover`; `--on-accent` |
| A mark or letter on any other fill: a status disc, an avatar | `--on-fill`, white or near-black by APCA (`theme-design`) |
| Accent-coloured words | `--accent-text` |
| Link | `--link` |
| Ok, warning, error, info words and icons | `--success`, `--warning`, `--danger`, `--info` |
| Issue states, priority | `--state-*`, `--urgent`, defaulting to the four above; the tick or arrows on a filled state disc `--state-mark`, a cut-out mark (Urgent's "!") `--icon-cutout` |
| Diff line backgrounds | `--diff-add`, `--diff-remove` |
| Terminal's 16 colours | `--term-0` to `--term-15` |
| Elevation: panel, menu, modal | `--shadow-panel`, `--shadow-pop`, `--shadow-modal` |
| Corners: inline code, a key cap, a lozenge; an icon button, a row in a list or menu; a text field, a chip, a menu; a card, a board's column; the inset panels; your message, a review card; a pill, a switch's track | `--radius-mark` 4, `--radius-control` 6, `--radius-field` 8, `--radius-card` 10, `--radius-panel` 12, `--radius-bubble` 14, `--radius-pill`; a button's `--radius-button`, the pill |
| Behind a modal | `--overlay` |
| UI font, code font | `--font`, `--mono` |
| Text sizes: 12, 13, 14, 15, 18 and 24px | `--font-size-xs`, `-sm`, `-md`, `-lg`, `-xl`, `-2xl` |
| A title's font: a page's, a chat's, an issue's, a heading in a reply or a document | `--font-title`, defaulting to `--font` |
| Weights: body (Linear's 450 in Inter Variable), a button or a name, a heading, bold | `--weight-regular`, `--weight-medium`, `--weight-semibold`, `--weight-bold` |
| A control's height: 20, 24, 28 and 32px; an icon, 14 and 16px | `--control-xs`, `-sm`, `-md`, `-lg`; `--icon-sm`, `--icon-md` |
| A list's row and a page's head, 44px; the chat's column, 760px: the conversation, the composer, the cards in it | `--row`; `--column` |
| Gaps and padding, named by size as Primer's base sizes are | `--space-2`, `-4`, `-6`, `-8`, `-10`, `-12`, `-16`, `-24` |
| Motion: glide, a fast start and a long stop, slide, for what comes in from an edge, and resize, for the rail and the page beside it; a hover's colour, a state change, a move, a resize | `--ease-glide`, `--ease-slide`, `--ease-resize`; `--duration-quick` 0.1s, `--duration-state` 0.15s, `--duration-move` 0.2s, `--duration-resize` 0.25s |

  When no role fits, add one to luic, with Linear's dark value as its default and its light one in luic's `themes.css`, with a row here. A new component reads roles; it adds a component token only for a value Linear measured, with its default role. Slack's and Jira's brand colours are the same in light and dark.
- Two text sizes on purpose: app views and documents are compact, and the top bar's Read mode (`html.read-mode`) switches documents to the reading rules. The sizes are in `rein.css`.

## Turned down

What the user saw or was offered and did not want, which the code cannot show. Don't build or propose one of these again unless they ask. Add a line only when they turn something down: what never to do, and why. What a screen does now is read in its code.

- No welcome page or steps to click through for someone new: "don't build welcome page" (25 Dec).
- No todo list, Todos page or due dates: reminders are in Todoist. "now that i'm switching to todoist, i think we'll have desk becomes a wrapper interface and agent sdk over claude only" (27 Dec).
- No page, board or front door for the agents' running work: the list in the Ctrl K box and a lead chat's strip show it. "why do we need a new page again" (13 Dec).
- No list of the agents in a column beside the chat: "how it's listed is kind of ugly. No linear spirit", "i really like a single zen chat interface in the middle" (25 Dec, REIN-1738).
- No list under the blank chat's composer: "a wide open space on top and a real long bottom list" (25 Dec, REIN-1738).
- No dot, ring or checkbox for where a session stands: it wears Linear's status icon, as an issue does. "i want to stop using dots", "i don't like the new icons you invented" (25 Dec, REIN-1738).
- No filling pie, nor green, for In review: "in review means another closer step to the final result but honestly here it's more like, asking for human attention" (31 Dec). It wears Linear's Triage in Linear's orange ("we'll use that from linear rather than the in review green"), and Waiting is grey, since it asks nothing of the user.
- No breathing dot for work under way, and no words beside it on the composer's strip: each kind is Linear's icon for it and a number, still, its words in the tooltip, and what moves is the shimmer on "Working". "the blipping dot. It's ugly", "we should use icons instead" (26 Dec, REIN-1751).
- No count of a subagent's steps in the strip's running list: "i don't think i need to know how much steps does an agent take. it doesn't matter" (31 Dec).
- No teams, projects or Workspace section in the sidebar, whose place an issue's labels took, and no Automations tab.
- No palette but Linear's: "linear as the only one, using luic" (27 Dec).
- No settings page or switch, and no Extensions page: each thing behaves one way. "no setting at all" (27 Dec).
- No bridge or other shape joining the rail's current icon to the page: "just get the normal linear effect on selected sidebar item is enough" (25 Dec).
- No mode or other choice to make before a chat's first message: "the less knobs user has to toggle the better" (20 Dec, on a Code and Chat switch).
- No panel or card over the composer for tasks, teammates or background work: they took "even half of the screen" (8 Dec). They are the strip's parts, each opening on a click.
- No issue, plan or changes in a panel beside a chat or a sheet over it: each is a tab of the chat. "all could be on a single screen" (28 Oct).
- Nothing added to a chat's head without taking something out: it "looks kinda tight" (28 Oct). The one thing it gained since is how many agents wait and work, at its right end, when the window's bar went (27 Dec).
- No bar along the window's bottom at rest, nor anything put in it to fill it: it shows only while an extension has an item in it. "status bar literally has nothing anymore", "is there a leaner design" (27 Dec).
- No colour on a gauge or a number, save the warning and error tones of an item in the window's bar: "coloring is bad. usually we should use black and white" (1 Nov). No tick on the context ring and no list under the Context card's bar (14 Dec).
- No context gauge in the composer, since a chat compacts itself: the count is the Context row of a chat's Ctrl K actions, and Enter there opens its card. "I don't think we need the current context window. In the chat anymore ... maybe we do, but very seldomly" (27 Dec).
- No second, plainer drawing for a chat with no issue: "bare" is about what the session runs on (25 Nov).
- No voice screen: voice is dictation into the composer, which the user can edit before it goes (13 Dec).
- No red on the mic or round the composer while dictating: the mic is Linear's quiet pill of Cancel, a waveform and Stop. "we don't need all the red anymore" (25 Dec).
- No separate menus for the model and the effort, and no grid of the two: one panel, a list and a slider (11 Dec).
- No Changes view that opens on one commit or step: "it breaks the whole picture view" (15 Dec). Its files are a tree, never a flat list.
- No box, mark or one-line summary for a thought: it reads as a reply does. "box looks kinda ugly" (5 Dec).
- No line of an issue's facts under a chat's title, and no folder in the composer of a chat that has started: "this is not what i want", "i don't like the current dir in the composer", "just get back the properties page" (27 Dec, REIN-1767).
- No list of threads on an issue's page, in its menus or in the New issue panel, and no session id in its Properties: "we just need to remove the threads", "i don't think i need session id" (27 Dec, REIN-1767). What a chat follows is the bell on its composer's strip.
- No large blue Open chat or Start on an issue, "a bit more lowkey" (22 Dec), and no "7 / 187" walker (28 Oct).
- Nothing of keeper's in rein, no page, item or number: "we now separate keeper versus desk" (27 Dec).
- No filter button, filter menu or `key:value` in the Ctrl K box: a filter is offered from what is typed, and Tab takes it. "we are looking for filter on omnibox. not the filter alone" (25 Dec).

## Checking

A change that moves rein's look from the stylesheets into StyleX draws the same, and `pnpm --filter web diff:style` shows it: it draws each scene in `scripts/style-diff-scenes.ts` with two builds on one rein's data, the base and the change, in light and dark at rein's and the phone's width, and lists each element whose computed style differs. Run it against a rein of your own (a test copy, or one by hand as CLAUDE.md says) with `--server`, and a build of main, `vite build --outDir`, as `--base`; add a scene for each state the change draws (a menu open, a row hovered). A difference it lists is a bug, or one the commit says it means.

Screenshot a UI change on a test copy at 1436x862, light and dark, before calling it done. A token change is checked by building the CSS before and after and comparing every custom property's computed value in a browser, for light and dark: the colours drawn must match unless the change meant them to differ. Serve each build's CSS on a bare page and read `getComputedStyle(document.documentElement)` for every name the stylesheets set, with `data-theme` set to each.

Check a phone change at 412x891, the user's Galaxy A56, with `isMobile` and `hasTouch` on, and again at 412x540, the room its keyboard leaves. Use `tap()` while the composer has the focus, since a mouse click does not show the layout moving under the finger, and look at the composer's foot on a working chat, where one more chip pushes Send off the edge.

In the agents' Chrome, `localStorage.theme` beats an emulated colour scheme: set it, reload, and take it out after. It reports `hover: none`, so it shows what a phone always shows until that `@media` rule is deleted in the page.
