# desk's UI

desk's look lives in its code. From 3 to 13 Dec 2026 it was designed in Penpot and the CSS copied it; on 13 Dec the user moved design back into the code: "let's abandon penpot and drawing mockups and screens in code instead". A UI change is mocked up in desk's own code on a test desk before it is built, as the `ui-mockup` skill says, which also holds the rules every app's UI obeys. `linear-ui` says how Linear looks, `desk-ui` what desk does with it, and `theme-design` measures a new colour. The Penpot boards drawn before then (project desk, file `Design system`) are history; where one differs from the code, the code wins.

## Where each thing lives

- **oneui's colours**: `apps/web/src/styles/tokens.css`, edited by hand. Its first block, `:root[data-palette=oneui]`, holds the palette's ramps (`--ink-50`…) and the dark roles; `:root[data-palette=oneui][data-theme=light]` the light roles.
- **Everything else**: `desk.css`: the Linear and Paper themes, oneui's glass, shadows, `--radius-panel` and the component tokens' defaults; `styles/jetbrains.css` the JetBrains theme, cloned from the IDEs' Islands theme files; `styles/noel.css` the Noel theme.

## Rules every UI change obeys

- No colour in a rule, a component or an SVG: a rule reads a role, or a component token that defaults to one; icons take theirs through `style={{ color: "var(--…)" }}`. `pnpm --filter web check` runs `scripts/check-ui.ts`, which fails on a colour written out anywhere but a theme's `:root` block; in a `.ts` or `.tsx` line that cannot take a variable, such as a meta tag's, a `colour-ok` comment says why.
- Colours come in two layers. A theme sets only the roles, in a block per palette and mode (`:root[data-palette=paper][data-theme=light]`). The component tokens (`--bg-tip`, `--btn-hover`, `--state-done`…) each default to a role in the first `:root` block of `desk.css`, and Linear's blocks also set each to its measured value. Pick the role by what the element is:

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
| The inset panels' corners | `--radius-panel` |
| The window's and the inset panels' backgrounds, as `background` values, so a theme can lay its roles over a picture (oneui's glass over `frame/mesh.ts`); the sidebar's bridge, which must match the panel | `--app-fill`, `--panel-fill`, `--bridge-fill`, defaulting to `--bg-app` and `--bg-panel` |
| Behind a modal | `--overlay` |
| UI font, code font | `--font`, `--mono` |
| Text sizes: 12, 13, 14, 15, 18 and 24px; a theme may map them to its own (JetBrains' 12, 13 and 16) | `--font-size-xs`, `-sm`, `-md`, `-lg`, `-xl`, `-2xl` |
| A title's font: a page's, a chat's, an issue's, a heading in a reply or a document | `--font-title`, defaulting to `--font` |

  When no role fits, add one: in both of `tokens.css`'s blocks, then in every theme's blocks in `desk.css` that carry their own, with a row here, in the same change. A new component reads roles; it adds a component token only for a value Linear measured, with its default role. Slack's and Jira's brand colours stay fixed in every theme.
- Two text sizes on purpose: app views and documents are compact, and the top bar's Read mode (`html.read-mode`) switches documents to the reading rules. The sizes are in `desk.css`.

## Checking

Screenshot a UI change on a test desk at 1436x862, light and dark, in Linear's theme and the user's (Paper, oneui), before calling it done. A token change is checked by building the CSS before and after and comparing every custom property's computed value in a browser, for each palette and mode: the colours drawn must match unless the change meant them to differ. That is how the move of oneui's colours into `tokens.css` was checked on 3 Dec (2,520 comparisons, none differing in the colour drawn).
