// The tabs at the bottom of a phone's screen, in the sidebar's rail's place: its three links, the Inbox, where the app
// opens and an agent's report lands, Issues and Chats; and a new chat with desk's agent. The CSS shows the tabs at phone width only.
import { observer } from "mobx-react-lite";
import { useLocation } from "react-router";
import { Go } from "../app/nav";
import { newSession } from "../sessions/Dock";
import { issues } from "../store/issues";
import { CHATS_ICON, GLYPH, INBOX_ICON, ISSUES_ICON } from "../ui/icons";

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
      <button className="tab" type="button" onClick={() => newSession()}>{GLYPH.chat}New chat</button>
    </nav>
  );
});
