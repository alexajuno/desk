// The tabs at the bottom of a phone's screen, in the sidebar's rail's place: its links, the Inbox, where the app opens
// and an agent's report lands, Issues, Chats, whose bar starts a new chat (lists/ChatsPage.tsx), Board and Extensions. The
// CSS shows the tabs at phone width only.
import { observer } from "mobx-react-lite";
import { useLocation } from "react-router";
import { Go } from "../app/nav";
import { issues } from "../store/issues";
import { BOARD_ICON, CHATS_ICON, EXTENSIONS_ICON, INBOX_ICON, ISSUES_ICON } from "../ui/icons";

export const Tabs = observer(function Tabs() {
  const { pathname } = useLocation();
  const at = (...paths: string[]) => (paths.some((p) => pathname === p || pathname.startsWith(`${p}/`)) ? " here" : "");
  return (
    <nav className="tabs">
      <Go className={`tab${at("/inbox")}`} to="/inbox">
        {INBOX_ICON}Inbox{issues.unread.length > 0 && <span className="count">{issues.unread.length}</span>}
      </Go>
      <Go className={`tab${at("/issues")}`} to="/issues">{ISSUES_ICON}Issues</Go>
      <Go className={`tab${at("/chats", "/sessions")}`} to="/chats">{CHATS_ICON}Chats</Go>
      <Go className={`tab${at("/board")}`} to="/board">{BOARD_ICON}Board</Go>
      <Go className={`tab${at("/extensions")}`} to="/extensions">{EXTENSIONS_ICON}Extensions</Go>
    </nav>
  );
});
