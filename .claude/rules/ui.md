---
paths:
  - "apps/web/**"
---

# desk’s UI

- Before you build or style anything here, load `linear-ui`, what Linear does, then `desk-ui`, what desk does with it.
- Before you add or change a colour, a role or a theme, load `theme-design`: it holds how the tokens are layered and the measures a colour must pass (contrast, chroma, ΔE), with a script that checks them.
- desk's components copy Linear's: borrow a Linear component before inventing one. Its colours come from a theme, Linear's (measured on linear.app, the values and where at the top of `desk.css`) or one of the user's, Paper (`~/projects/designs/paper`) or oneui (`~/projects/designs/oneui`).
- No colour in a rule, a component or an SVG: a rule reads a role, or a component token that defaults to one; icons take theirs through `style={{ color: "var(--…)" }}`.
- Colours come in two layers, at the top of `desk.css`. A theme sets only the roles, in a block per palette and mode (`:root[data-palette=paper][data-theme=light]`). The component tokens (`--bg-tip`, `--btn-hover`, `--state-done`…) each default to a role in the first `:root` block, and Linear's blocks also set each to its measured value. Pick the role by what the element is:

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

  When no role fits, add one, set in every theme's blocks, with a row here, in the same change. A new component reads roles; it adds a component token only for a value Linear measured, with its default role. Slack's and Jira's brand colours stay fixed in every theme. `pnpm --filter web check` runs `scripts/check-ui.ts` after the types, which fails on a colour written out anywhere else; in a `.ts` or `.tsx` line that cannot take a variable, such as a meta tag's, a `colour-ok` comment says why.
- One primary button per view, for the next step.
- Two text sizes on purpose: app views and documents are compact, and the top bar's Read mode (`html.read-mode`) switches documents to the reading rules. The sizes are in `desk.css`.
- Check a UI change with a screenshot at 1436x862, light and dark, in Linear's theme and the user's (Paper, oneui), before calling it done.
