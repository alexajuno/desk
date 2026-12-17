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
import { observer } from "mobx-react-lite";
import { useLocation } from "react-router";
import { deskPath } from "../app/nav";
import { life } from "../life/store";
import { issues } from "../store/issues";
import { RailIcon } from "../ui/icons";
import { NavCount, NavItem, Side, SideRail } from "../ui/Side";

export const Sidebar = observer(function Sidebar() {
  const here = deskPath(useLocation().pathname);
  const under = (...paths: string[]) => paths.some((p) => here === p || here.startsWith(`${p}/`));
  const lit = [under("/inbox"), under("/todos"), under("/issues"), under("/chats", "/sessions"), life.on && under("/life"), under("/extensions")];
  return (
    <Side rail>
      <SideRail at={lit.findIndex(Boolean)}>
        <NavItem rail here={lit[0]} to="/inbox" title="Inbox  G then I" aria-label="Inbox" icon={<RailIcon which="inbox" />}>
          {issues.unread.length > 0 && <NavCount>{issues.unread.length}</NavCount>}
        </NavItem>
        <NavItem rail here={lit[1]} to="/todos" title="Todos  G then T" aria-label="Todos" icon={<RailIcon which="todos" />} />
        <NavItem rail here={lit[2]} to="/issues" title="Issues  G then E" aria-label="Issues" icon={<RailIcon which="issues" />} />
        <NavItem rail here={lit[3]} to="/chats" title="Chats  G then C" aria-label="Chats" icon={<RailIcon which="chats" />} />
        {life.on && <NavItem rail here={lit[4]} to="/life" title="Life  G then L" aria-label="Life" icon={<RailIcon which="life" />} />}
        <NavItem rail here={lit[5]} to="/extensions" title="Extensions  G then X" aria-label="Extensions" icon={<RailIcon which="extensions" />} />
      </SideRail>
    </Side>
  );
});
