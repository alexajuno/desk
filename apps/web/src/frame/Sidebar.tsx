// The sidebar on every page: a rail of icons, as VS Code's activity bar; Extensions
// joined it on 29 Nov ("we need an extension tab"), beside them, since one set apart "will look weird and lonely"
// (the user), with no toggle: "instead of expanding to an sidebar that looks empty
// now, i think we can mirrors vscode. i mean, maybe no toggle anymore, just tooltips" (the user, 17 Nov). Each icon's
// name and keys show in its tooltip, to its right (ui/tooltip.ts). Teams and projects left on 17 Nov for an issue's labels;
// the chats left for their own page (lists/ChatsPage.tsx).
//
// The icons stand in the rail's middle, and the page reaches out to the current one: "move them to the center
// of the sidebar", "i'm imagingin about a hole connects between the sidebar and the main page" (the user, 17 Nov), who
// picked the bridge over a hollow in the page's edge and an accent line on it.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useLocation } from "react-router";
import { appAt, isHere, railed } from "../app/define";
import { RailApps } from "./Apps";
import { NavCount, NavItem, Side, SideRail } from "../ui/Side";
import { color, radius } from "../ui/tokens.stylex";

export const Sidebar = observer(function Sidebar() {
  const { pathname } = useLocation(), pages = railed(appAt(pathname));
  return (
    <Side rail>
      <RailApps />
      <SideRail at={pages.findIndex((p) => isHere(p, pathname))}>
        {pages.map((p) => {
          const count = p.count?.() ?? 0;
          return <NavItem key={p.id} rail here={isHere(p, pathname)} to={p.to!} title={`${p.name}  ${p.keys}`} aria-label={p.name} icon={p.icon}>{count > 0 ? <NavCount>{count}</NavCount> : p.waits?.() && !isHere(p, pathname) && <span role="img" aria-label="Waits for you" {...stylex.props(s.dot)} />}</NavItem>;
        })}
      </SideRail>
    </Side>
  );
});

const s = stylex.create({
  dot: { position: "absolute", top: 3, right: 3, width: 6, height: 6, borderRadius: radius["--radius-pill"], backgroundColor: color["--accent"] },
});
