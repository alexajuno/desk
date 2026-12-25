import { createElement, type AnchorHTMLAttributes, type ReactNode } from "react";
import { Link } from "react-router";
import { appAt } from "./define";

// desk's pages, all drawn by the app. A link to anything else under desk (a screenshot an issue keeps, a raw file)
// loads it as a plain link.
const PORTED = [/^\/issue\/[\w-]+$/, /^\/issues(\/(active|backlog))?$/, /^\/backlog$/, /^\/teams$/, /^\/todos$/, /^\/agent\/[\w.-]+$/, /^\/team\/[\w-]+(\/(issues|all|active|backlog|projects))?$/, /^\/projects$/, /^\/project\/[\w-]+(\/issues|\/activity)?$/, /^\/$/,
  /^\/inbox$/, /^\/chats$/, /^\/search$/, /^\/sessions$/, /^\/sessions\/[0-9a-f-]{36}$/, /^\/settings(\/[\w-]+)?$/, /^\/extensions(\/[\w-]+)?$/, /^\/design$/, /^\/issue\/[\w-]+\/f\/[^/]+\.md$/];

export function ported(path: string) {
  const { pathname } = new URL(path, location.origin);
  return PORTED.some((re) => re.test(pathname)) || appAt(pathname).home !== "/";
}

// desk's path for the page the app shows now.
export const deskPath = (pathname = location.pathname) => pathname;

// A link to one of desk's pages: inside the app when the page lives here, else a plain link to the old page.
export function Go({ to, children, ...rest }: { to: string; children?: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return ported(to) ? createElement(Link, { to, ...rest }, children) : createElement("a", { href: to, ...rest }, children);
}

export const AppLink = ({ href, ...rest }: { href: string } & AnchorHTMLAttributes<HTMLAnchorElement>) => createElement(Go, { to: href, ...rest });

// Moves to one of desk's pages: inside the app when it lives here, else by loading the old page. main.tsx gives it
// the router's navigate.
let navigate: (to: string, opts?: { replace?: boolean }) => unknown = (to) => { location.href = to; };
export const setNavigate = (fn: typeof navigate) => { navigate = fn; };
export function go(to: string, opts?: { replace?: boolean }) {
  if (ported(to)) navigate(to, opts);
  else location.href = to;
}
