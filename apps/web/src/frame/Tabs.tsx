// The tabs at the bottom of a phone's screen, in the sidebar's rail's place: its links. The
// CSS shows the tabs at phone width only.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import type { CSSProperties, ReactNode } from "react";
import { useLocation } from "react-router";
import { Go } from "../app/nav";
import { life } from "../life/store";
import { extras } from "./theme";
import { issues } from "../store/issues";
import { RailIcon } from "../ui/icons";
import { media } from "../ui/media.stylex";
import { color, part, radius, space, type } from "../ui/tokens.stylex";

const FILL: CSSProperties = { background: "var(--tabs-fill)" };

export const Tabs = observer(function Tabs() {
  const { pathname } = useLocation();
  const at = (...paths: string[]) => paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  return (
    <nav {...stylex.props(s.tabs)} style={FILL}>
      <Tab here={at("/inbox")} to="/inbox" icon="inbox">
        Inbox{issues.unread.length > 0 && <span {...stylex.props(s.count)}>{issues.unread.length}</span>}
      </Tab>
      <Tab here={at("/todos")} to="/todos" icon="todos">Todos</Tab>
      <Tab here={at("/issues")} to="/issues" icon="issues">Issues</Tab>
      <Tab here={at("/chats", "/sessions")} to="/chats" icon="chats">Chats</Tab>
      {life.on ? <Tab here={at("/life")} to="/life" icon="life">Life</Tab> : <Tab here={at("/extensions")} to="/extensions" icon="extensions">Extensions</Tab>}
    </nav>
  );
});

const Tab = observer(function Tab({ here, to, icon, children }: { here: boolean; to: string; icon: "inbox" | "todos" | "issues" | "chats" | "life" | "extensions"; children: ReactNode }) {
  return (
    <Go {...stylex.props(s.tab, here && s.here)} to={to}>
      <RailIcon which={icon} className={stylex.props(s.icon, extras.decor === "noel" && s.iconNoel).className} />{children}
    </Go>
  );
});

const s = stylex.create({
  tabs: {
    "--tabs-fill": { default: null, [media.phone]: "var(--panel-fill)" },
    display: { default: "none", [media.phone]: "flex" },
    position: { default: null, [media.phone]: "fixed" },
    left: { default: null, [media.phone]: 0 },
    right: { default: null, [media.phone]: 0 },
    bottom: { default: null, [media.phone]: 0 },
    zIndex: { default: null, [media.phone]: 7 },
    boxSizing: { default: null, [media.phone]: "border-box" },
    height: { default: null, [media.phone]: part["--tabs-h"] },
    paddingBottom: { default: null, [media.phone]: "env(safe-area-inset-bottom)" },
    borderTopWidth: { default: null, [media.phone]: 1 },
    borderTopStyle: { default: null, [media.phone]: "solid" },
    borderTopColor: { default: null, [media.phone]: color["--border-1"] },
  },
  tab: {
    position: "relative",
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: space["--space-4"],
    height: 56,
    padding: 0,
    borderWidth: 0,
    borderStyle: "none",
    borderRadius: 0,
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    fontFamily: type["--font"],
    fontSize: 11,
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-3"],
    textDecorationLine: "none",
    WebkitTapHighlightColor: "transparent",
  },
  here: { color: color["--text-1"] },
  icon: { width: 18, height: 18 },
  iconNoel: { width: 20, height: 20 },
  count: {
    position: "absolute",
    top: 5,
    left: "calc(50% + 6px)",
    boxSizing: "border-box",
    minWidth: 16,
    height: 16,
    paddingBlock: 0,
    paddingInline: space["--space-4"],
    borderRadius: radius["--radius-pill"],
    backgroundColor: color["--accent"],
    fontFamily: type["--font"],
    fontSize: 10,
    fontWeight: type["--weight-medium"],
    lineHeight: "16px",
    color: color["--on-accent"],
  },
});
