// The sidebar on every page: a rail of icons, as VS Code's activity bar; Extensions
// joined it on 29 Nov ("we need an extension tab"), beside them, since one set apart "will look weird and lonely"
// (the user). Each icon's
// name and keys show in its tooltip, to its right (ui/tooltip.ts). Teams and projects left on 17 Nov for an issue's labels;
// the chats left for their own page (lists/ChatsPage.tsx).
//
// The icons stand in the rail's middle: "move them to the center
// of the sidebar" (the user, 17 Nov).
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useLayoutEffect } from "react";
import { useLocation } from "react-router";
import { appAt, isHere, railed } from "../app/define";
import { RailApps } from "./Apps";
import { drawRail, rail, setWide } from "./rail";
import { NavCount, NavItem, Side, SideEdge, SideRail } from "../ui/Side";
import { color, radius } from "../ui/tokens.stylex";

export const Sidebar = observer(function Sidebar() {
  const { pathname } = useLocation(), pages = railed(appAt(pathname)), bare = pages.length < 2;
  useLayoutEffect(() => { drawRail(bare); return () => drawRail(false); }, [bare]);
  if (bare) return null;
  return (
    <Side rail>
      <RailApps />
      <SideRail>
        {pages.map((p) => {
          const count = p.count?.() ?? 0;
          return <NavItem key={p.id} rail wide={rail.wide} here={isHere(p, pathname)} to={p.to!} title={rail.wide ? "" : `${p.name}  ${p.keys}`} name={p.name} icon={p.icon}>{count > 0 ? <NavCount>{count}</NavCount> : p.waits?.() && !isHere(p, pathname) && <span role="img" aria-label="Waits for you" {...stylex.props(s.dot)} />}</NavItem>;
        })}
      </SideRail>
      <SideEdge wide={rail.wide} onWide={setWide} />
    </Side>
  );
});

const s = stylex.create({
  dot: { position: "absolute", top: 5, left: "calc(50% + 6px)", width: 6, height: 6, borderRadius: radius["--radius-pill"], backgroundColor: color["--accent"] },
});
