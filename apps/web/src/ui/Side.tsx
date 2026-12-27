import { NavItem as PlainNavItem, NavTitle as PlainNavTitle, Side as PlainSide, type NavItemProps as PlainNavItemProps } from "luic";
import type { ReactNode } from "react";
import { join } from "./sx";

export { NavCount, NavLabel, SideEdge, SideRail } from "luic";

export function Side({ rail, hook, children }: { rail?: boolean; hook?: string; children: ReactNode }) {
  return <PlainSide rail={rail} hook={join("side", hook)}>{children}</PlainSide>;
}

export type NavItemProps = Omit<PlainNavItemProps, "href" | "iconXstyle"> & { to: string };

export function NavItem({ to, rail, hook, ...rest }: NavItemProps) {
  return <PlainNavItem {...rest} rail={rail} href={to} hook={join("nav-item", hook)} />;
}

export function NavTitle({ children }: { children: ReactNode }) {
  return <PlainNavTitle hook="nav-title">{children}</PlainNavTitle>;
}
