import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { cloneElement, type AnchorHTMLAttributes, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { Go } from "../app/nav";
import { extras } from "../frame/theme";
import { media } from "./media.stylex";
import { join, sx } from "./sx";
import { color, part, radius, space, type } from "./tokens.stylex";

export function Side({ rail, hook, children }: { rail?: boolean; hook?: string; children: ReactNode }) {
  return <aside {...sx(join("side", hook), s.side, rail ? s.rail : s.list)}>{children}</aside>;
}

export const SideRail = observer(function SideRail({ at, children }: { at: number; children: ReactNode }) {
  const noel = extras.decor === "noel";
  return (
    <nav {...stylex.props(s.links, noel && s.linksNoel)} style={at < 0 ? undefined : ({ "--at": at } as CSSProperties)}>
      {at >= 0 && <SideBridge />}
      {children}
    </nav>
  );
});

type Icon = ReactElement<{ className?: string }>;

export type NavItemProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "className" | "style"> & {
  to: string;
  here?: boolean;
  rail?: boolean;
  hook?: string;
  icon: Icon;
  xstyle?: stylex.StyleXStyles;
};

export const NavItem = observer(function NavItem({ here, rail, hook, icon, xstyle, children, ...rest }: NavItemProps) {
  const noel = rail && extras.decor === "noel";
  const art = cloneElement(icon, sx(icon.props.className, s.icon, rail && here && s.iconHere, noel && s.iconNoel));
  return (
    <Go {...rest} {...sx(join("nav-item", hook), s.item, here && s.here, rail && s.itemRail, rail && here && s.hereRail, noel && s.itemNoel, noel && here && s.hereNoel, xstyle)}>
      {art}{children}
    </Go>
  );
});

export const NavCount = observer(function NavCount({ children }: { children: ReactNode }) {
  return <span {...stylex.props(s.count, extras.decor === "noel" && s.countNoel)}>{children}</span>;
});

export function NavLabel({ children }: { children: ReactNode }) {
  return <div {...stylex.props(s.label)}>{children}</div>;
}

export function NavTitle({ children }: { children: ReactNode }) {
  return <span {...sx("nav-title", s.title)}>{children}</span>;
}

const REACH = 46, PAST = 1.5, TALL = 36, ROUND = 10, FLARE = 8;
const EDGE = (() => {
  const h = TALL + 2 * FLARE;
  return `M ${REACH} 0 A ${FLARE} ${FLARE} 0 0 1 ${REACH - FLARE} ${FLARE} L ${ROUND} ${FLARE} A ${ROUND} ${ROUND} 0 0 0 0 ${FLARE + ROUND} `
    + `L 0 ${h - FLARE - ROUND} A ${ROUND} ${ROUND} 0 0 0 ${ROUND} ${h - FLARE} L ${REACH - FLARE} ${h - FLARE} A ${FLARE} ${FLARE} 0 0 1 ${REACH} ${h}`;
})();

function SideBridge() {
  const h = TALL + 2 * FLARE;
  return (
    <svg {...stylex.props(s.bridge)} width={REACH + PAST} height={h} viewBox={`0 0 ${REACH + PAST} ${h}`} aria-hidden="true">
      <path d={`${EDGE} L ${REACH + PAST} ${h} L ${REACH + PAST} 0 Z`} style={{ fill: "var(--bridge-fill)" }} />
      <path d={EDGE} style={{ fill: "none", stroke: "var(--border-2)", strokeWidth: 0.5 }} />
    </svg>
  );
}

const s = stylex.create({
  side: {
    position: "fixed",
    top: 0,
    left: 0,
    bottom: "var(--status-bar-h)",
    width: "var(--side-w)",
    boxSizing: "border-box",
    paddingTop: space["--space-12"],
    paddingRight: space["--space-2"],
    paddingBottom: space["--space-12"],
    paddingLeft: space["--space-12"],
    overflowX: "hidden",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: 1,
    scrollbarWidth: "thin",
    scrollbarColor: `${color["--scrollbar"]} transparent`,
    scrollbarGutter: "stable",
  },
  list: {},
  rail: {
    zIndex: 6,
    display: { default: "flex", [media.phone]: "none" },
    justifyContent: "center",
    paddingRight: space["--space-12"],
    overflowX: "visible",
    overflowY: "visible",
    scrollbarGutter: "auto",
  },
  links: { "--rail-gap": "10px", position: "relative", display: "flex", flexDirection: "column", gap: "var(--rail-gap)", flex: "none" },
  linksNoel: { "--rail-gap": "8px" },
  bridge: {
    display: part["--rail-bridge"],
    position: "absolute",
    left: -6,
    top: -12,
    pointerEvents: "none",
    translate: "0 calc(var(--at) * (28px + var(--rail-gap)))",
    transitionProperty: { default: "translate", [media.still]: "none" },
    transitionDuration: { default: "0.18s", [media.still]: "0s" },
    transitionTimingFunction: "ease",
  },
  item: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    height: 28,
    paddingBlock: 0,
    paddingRight: 9,
    paddingLeft: space["--space-6"],
    borderRadius: radius["--radius-field"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-side-hover"] },
    color: { default: color["--text-3"], ":hover": color["--text-2"] },
    fontWeight: type["--weight-medium"],
    textDecorationLine: "none",
    whiteSpace: "nowrap",
  },
  here: {
    backgroundColor: { default: color["--bg-active"], ":hover": color["--bg-active"] },
    color: { default: color["--text-1"], ":hover": color["--text-1"] },
  },
  itemRail: { width: 28, boxSizing: "border-box", paddingRight: space["--space-6"], paddingLeft: space["--space-6"] },
  hereRail: {
    backgroundColor: { default: color["--rail-here"], ":hover": color["--rail-here-hover"] },
    backgroundPosition: "0 0",
    borderRadius: part["--rail-here-radius"],
  },
  hereNoel: { backgroundPosition: "0% 0%" },
  itemNoel: { width: 34, height: 34, paddingRight: 0, paddingLeft: 0, justifyContent: "center", borderRadius: 10 },
  icon: { width: 16, height: 16, color: color["--text-3"] },
  iconHere: { color: color["--rail-here-icon"] },
  iconNoel: { width: 18, height: 18 },
  count: {
    position: "absolute",
    top: -3,
    right: -5,
    boxSizing: "border-box",
    minWidth: 15,
    height: 15,
    marginLeft: "auto",
    paddingBlock: 0,
    paddingInline: space["--space-4"],
    borderRadius: radius["--radius-pill"],
    backgroundColor: color["--accent"],
    fontFamily: type["--font"],
    fontSize: 10,
    fontWeight: type["--weight-medium"],
    lineHeight: "15px",
    color: color["--on-accent"],
    textAlign: "center",
  },
  countNoel: { top: -4, right: -6 },
  label: {
    display: "flex",
    alignItems: "center",
    height: 28,
    paddingTop: space["--space-12"],
    paddingInline: space["--space-6"],
    paddingBottom: 0,
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    color: color["--text-3"],
  },
  title: { overflow: "hidden", textOverflow: "ellipsis" },
});
