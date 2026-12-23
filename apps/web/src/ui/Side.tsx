import * as stylex from "@stylexjs/stylex";
import { NavCount as PlainNavCount, NavItem as PlainNavItem, NavTitle as PlainNavTitle, Side as PlainSide, SideRail as PlainSideRail, type NavItemProps as PlainNavItemProps } from "luic";
import { observer } from "mobx-react-lite";
import type { ReactNode } from "react";
import { extras } from "../frame/theme";
import { join } from "./sx";

export { NavLabel } from "luic";

export function Side({ rail, hook, children }: { rail?: boolean; hook?: string; children: ReactNode }) {
  return <PlainSide rail={rail} hook={join("side", hook)}>{children}</PlainSide>;
}

export const SideRail = observer(function SideRail({ at, children }: { at: number; children: ReactNode }) {
  return <PlainSideRail at={at} xstyle={extras.decor === "noel" && s.linksNoel as stylex.StyleXStyles}>{children}</PlainSideRail>;
});

export type NavItemProps = Omit<PlainNavItemProps, "href" | "iconXstyle"> & { to: string };

export const NavItem = observer(function NavItem({ to, rail, here, hook, xstyle, ...rest }: NavItemProps) {
  const noel = rail && extras.decor === "noel";
  return <PlainNavItem {...rest} rail={rail} here={here} href={to} hook={join("nav-item", hook)} iconXstyle={noel && s.iconNoel} xstyle={[noel && s.itemNoel, xstyle]} />;
});

export const NavCount = observer(function NavCount({ children }: { children: ReactNode }) {
  return <PlainNavCount xstyle={extras.decor === "noel" && s.countNoel}>{children}</PlainNavCount>;
});

export function NavTitle({ children }: { children: ReactNode }) {
  return <PlainNavTitle hook="nav-title">{children}</PlainNavTitle>;
}

const s = stylex.create({
  linksNoel: { "--rail-gap": "8px" },
  itemNoel: { width: 34, height: 34, paddingRight: 0, paddingLeft: 0, justifyContent: "center", borderRadius: 10 },
  iconNoel: { width: 18, height: 18 },
  countNoel: { top: -4, right: -6 },
});
