// The sidebar on every page: a rail of icons, Inbox, Issues, Chats, Board and Extensions, as VS Code's activity bar; the fourth
// joined the three on 29 Nov ("we need an extension tab"), beside them, since one set apart "will look weird and lonely"
// (the user), with no toggle: "instead of expanding to an sidebar that looks empty
// now, i think we can mirrors vscode. i mean, maybe no toggle anymore, just tooltips" (the user, 17 Nov). Each icon's
// name and keys show in its tooltip, to its right (ui/tooltip.ts). Teams and projects left on 17 Nov for an issue's labels;
// the chats left for their own page (lists/ChatsPage.tsx).
//
// The icons stand in the rail's middle, and the page reaches out to the current one (Bridge): "move them to the center
// of the sidebar", "i'm imagingin about a hole connects between the sidebar and the main page" (the user, 17 Nov), who
// picked the bridge over a hollow in the page's edge and an accent line on it.
import { observer } from "mobx-react-lite";
import type { CSSProperties } from "react";
import { useLocation } from "react-router";
import { deskPath, Go } from "../app/nav";
import { issues } from "../store/issues";
import { BOARD_ICON, CHATS_ICON, EXTENSIONS_ICON, INBOX_ICON, ISSUES_ICON } from "../ui/icons";

export const Sidebar = observer(function Sidebar() {
  const here = deskPath(useLocation().pathname);
  const under = (...paths: string[]) => (paths.some((p) => here === p || here.startsWith(`${p}/`)) ? " here" : "");
  const lit = [under("/inbox"), under("/issues"), under("/chats", "/sessions"), under("/board"), under("/extensions")];
  const at = lit.findIndex(Boolean);
  return (
    <aside className="side rail">
      <nav className="rail-links" style={at < 0 ? undefined : ({ "--at": at } as CSSProperties)}>
        {at >= 0 && <Bridge />}
        <Go className={`nav-item${lit[0]}`} to="/inbox" title="Inbox  G then I" aria-label="Inbox">
          {INBOX_ICON}{issues.unread.length > 0 && <span className="count">{issues.unread.length}</span>}
        </Go>
        <Go className={`nav-item${lit[1]}`} to="/issues" title="Issues  G then E" aria-label="Issues">{ISSUES_ICON}</Go>
        <Go className={`nav-item${lit[2]}`} to="/chats" title="Chats  G then C" aria-label="Chats">{CHATS_ICON}</Go>
        <Go className={`nav-item${lit[3]}`} to="/board" title="Board  G then B" aria-label="Board">{BOARD_ICON}</Go>
        <Go className={`nav-item${lit[4]}`} to="/extensions" title="Extensions  G then X" aria-label="Extensions">{EXTENSIONS_ICON}</Go>
      </nav>
    </aside>
  );
});

// The bridge's shape: a tongue of the page, its fill and its edge, from just left of the icon to the page's edge
// (--side-w), round at its left end and flaring into the page's edge above and below, and a little past that edge, to
// cover the page's own line there. desk.css places it on the current icon and slides it between icons.
const REACH = 46, PAST = 1.5, TALL = 36, ROUND = 10, FLARE = 8;
const EDGE = (() => {
  const h = TALL + 2 * FLARE;
  return `M ${REACH} 0 A ${FLARE} ${FLARE} 0 0 1 ${REACH - FLARE} ${FLARE} L ${ROUND} ${FLARE} A ${ROUND} ${ROUND} 0 0 0 0 ${FLARE + ROUND} `
    + `L 0 ${h - FLARE - ROUND} A ${ROUND} ${ROUND} 0 0 0 ${ROUND} ${h - FLARE} L ${REACH - FLARE} ${h - FLARE} A ${FLARE} ${FLARE} 0 0 1 ${REACH} ${h}`;
})();

function Bridge() {
  const h = TALL + 2 * FLARE;
  return (
    <svg className="rail-bridge" width={REACH + PAST} height={h} viewBox={`0 0 ${REACH + PAST} ${h}`} aria-hidden="true">
      <path d={`${EDGE} L ${REACH + PAST} ${h} L ${REACH + PAST} 0 Z`} style={{ fill: "var(--bridge-fill)" }} />
      <path d={EDGE} style={{ fill: "none", stroke: "var(--border-2)", strokeWidth: 0.5 }} />
    </svg>
  );
}
