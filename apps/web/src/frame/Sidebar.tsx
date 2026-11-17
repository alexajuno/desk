// The sidebar on every page: a rail of three icons, Inbox, Issues and Chats ("we'll have only three icons on sidebar",
// the user, 17 Nov), as VS Code's activity bar, with no toggle: "instead of expanding to an sidebar that looks empty
// now, i think we can mirrors vscode. i mean, maybe no toggle anymore, just tooltips" (the user, 17 Nov). Each icon's
// name and keys show in its tooltip, to its right (ui/tooltip.ts). Teams and projects left on 17 Nov for an issue's tags;
// the chats left for their own page (lists/ChatsPage.tsx).
import { observer } from "mobx-react-lite";
import { useLocation } from "react-router";
import { deskPath, Go } from "../app/nav";
import { issues } from "../store/issues";
import { CHATS_ICON, INBOX_ICON, ISSUES_ICON } from "../ui/icons";

export const Sidebar = observer(function Sidebar() {
  const here = deskPath(useLocation().pathname);
  const under = (...paths: string[]) => (paths.some((p) => here === p || here.startsWith(`${p}/`)) ? " here" : "");
  return (
    <aside className="side rail">
      <Go className={`nav-item${under("/inbox")}`} to="/inbox" title="Inbox  G then I" aria-label="Inbox">
        {INBOX_ICON}{issues.unread.length > 0 && <span className="count">{issues.unread.length}</span>}
      </Go>
      <Go className={`nav-item${under("/issues")}`} to="/issues" title="Issues  G then E" aria-label="Issues">{ISSUES_ICON}</Go>
      <Go className={`nav-item${under("/chats", "/sessions")}`} to="/chats" title="Chats  G then C" aria-label="Chats">{CHATS_ICON}</Go>
    </aside>
  );
});
