import * as stylex from "@stylexjs/stylex";
import { NavItem as PlainNavItem, NavTitle as PlainNavTitle, Side as PlainSide, SideRail as PlainSideRail, type NavItemProps as PlainNavItemProps } from "luic";
import { observer } from "mobx-react-lite";
import type { ReactNode } from "react";
import { extras } from "../frame/theme";
import { join } from "./sx";

export { NavCount, NavLabel, SideEdge } from "luic";

export function Side({ rail, hook, children }: { rail?: boolean; hook?: string; children: ReactNode }) {
  return <PlainSide rail={rail} hook={join("side", hook)}>{children}</PlainSide>;
}

export const SideRail = observer(function SideRail({ children }: { children: ReactNode }) {
  return <PlainSideRail xstyle={extras.decor === "noel" && s.linksNoel}>{children}</PlainSideRail>;
});

export type NavItemProps = Omit<PlainNavItemProps, "href" | "iconXstyle"> & { to: string };

export const NavItem = observer(function NavItem({ to, rail, hook, ...rest }: NavItemProps) {
  return <PlainNavItem {...rest} rail={rail} href={to} hook={join("nav-item", hook)} iconXstyle={rail && extras.decor === "noel" && s.iconNoel} />;
});

export function NavTitle({ children }: { children: ReactNode }) {
  return <PlainNavTitle hook="nav-title">{children}</PlainNavTitle>;
}

const s = stylex.create({
  linksNoel: { gap: 8 },
  iconNoel: { width: 18, height: 18 },
});
