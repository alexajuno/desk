// The sidebar on every page (templates/base.html's aside.side), Linear's (measured on linear.app on 20 Oct): three
// links, Inbox, Issues and Chats ("we'll have only three icons on sidebar", the user, 17 Nov), so that hidden it can stay
// as a rail of their icons. Teams and projects left on 17 Nov for an issue's tags, which the Issues list filters and
// groups by; the chats left for their own page (lists/ChatsPage.tsx).
import { observer } from "mobx-react-lite";
import { useLocation } from "react-router";
import { deskPath, Go } from "../app/nav";
import { issues } from "../store/issues";
import { CHATS_ICON, INBOX_ICON, ISSUES_ICON, SIDE_ICON } from "../ui/icons";
import { HelpButton } from "./help";
import { toggleSide } from "./side";

// The links' hovers say where they go and their keys, as Linear's sidebar does; Issues' lists its tabs.
const ISSUES_TIP = "All issues  G then E\nActive  G then A\nBacklog  G then B";

export const Sidebar = observer(function Sidebar() {
  const here = deskPath(useLocation().pathname);
  const under = (path: string) => (here === path || here.startsWith(`${path}/`) ? " here" : "");
  return (
    <aside className="side">
      <Go className={`nav-item${under("/inbox")}`} to="/inbox" title="Inbox  G then I">
        {INBOX_ICON}<span className="nav-title">Inbox</span>
        {issues.unread.length > 0 && <span className="count">{issues.unread.length}</span>}
      </Go>
      <Go className={`nav-item${under("/issues")}`} to="/issues" title={ISSUES_TIP}>{ISSUES_ICON}<span className="nav-title">Issues</span></Go>
      <Go className={`nav-item${under("/chats")}`} to="/chats" title="Chats  G then C">{CHATS_ICON}<span className="nav-title">Chats</span></Go>
      {/* The toggle at the foot, under the links, where the rail keeps it too: on top it stood alone ("the current
          collapse button looks kinda lonely on top", the user, 17 Nov). */}
      <button className="side-icon side-toggle" type="button" onClick={toggleSide}
        onMouseEnter={(e) => { e.currentTarget.title = `${document.documentElement.classList.contains("side-collapsed") ? "Expand" : "Collapse"} sidebar  [`; }}>{SIDE_ICON}</button>
      {/* The foot holds the Help menu's ? only on a phone, which has no window bar to hold it (phone.css). */}
      <div className="side-foot">
        <HelpButton />
      </div>
    </aside>
  );
});
