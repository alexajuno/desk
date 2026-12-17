import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode, Ref } from "react";
import { Go } from "../app/nav";
import { openSearch } from "../search/SearchBox";
import { IconButton } from "./IconButton";
import { GLYPH } from "./icons";
import { media } from "./media.stylex";
import { join, sx } from "./sx";
import { color, part, size, space, type } from "./tokens.stylex";

type Div = Omit<HTMLAttributes<HTMLDivElement>, "style" | "className"> & { ref?: Ref<HTMLDivElement>; xstyle?: stylex.StyleXStyles };

export function Bar({ crumb, tools, children, split }: { crumb?: ReactNode; tools?: ReactNode; children?: ReactNode; split?: boolean }) {
  return (
    <header {...sx("bar", s.bar, split && s.split)}>
      {crumb}
      {children}
      <span {...stylex.props(s.right)}>
        {tools}
        <IconButton label="Search or run a command" icon={GLYPH.search} onMouseDown={(e) => e.preventDefault()} onClick={() => openSearch()} xstyle={s.find} />
      </span>
    </header>
  );
}

export function BarTitle({ page, xstyle, children }: { page?: boolean; xstyle?: stylex.StyleXStyles; children: ReactNode }) {
  return <span {...stylex.props(s.title, !page && s.barTitle, xstyle)}>{children}</span>;
}

export function BarLink({ to, crumb, children }: { to: string; crumb?: boolean; children: ReactNode }) {
  return <Go to={to} {...stylex.props(s.link, crumb && s.crumb, crumb && s.crumbLink)}>{children}</Go>;
}

export function BarSep({ xstyle }: { xstyle?: stylex.StyleXStyles }) {
  return <span {...stylex.props(s.sep, xstyle)}>›</span>;
}

export function BarCrumb({ children }: { children: ReactNode }) {
  return <span {...stylex.props(s.crumb)}>{children}</span>;
}

export function BarMore(props: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "style" | "type">) {
  return <button type="button" {...props} {...stylex.props(s.more)} />;
}

export function Scroll({ clip, hook, xstyle, ...rest }: Div & { clip?: boolean; hook?: string }) {
  return <div {...rest} {...sx(join("scroll", hook), s.scroll, clip && s.clip, xstyle)} />;
}

export function Page({ board, xstyle, ...rest }: Div & { board?: boolean }) {
  return <div {...rest} {...stylex.props(s.page, board && s.board, xstyle)} />;
}

const s = stylex.create({
  link: { textDecorationLine: "none", color: { default: color["--text-3"], ":hover": color["--text-1"] } },
  sep: { color: color["--text-4"] },
  crumb: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  crumbLink: { flexShrink: 0, maxWidth: "35%" },
  more: {
    width: 28,
    height: 24,
    padding: 0,
    justifyContent: "center",
    backgroundColor: { default: "transparent", ":hover": color["--bg-raised"] },
    backgroundPosition: { default: "0px 0px", ":hover": "initial" },
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    color: { default: color["--text-3"], ":hover": color["--text-1"] },
  },
  bar: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    height: size["--row"],
    flex: "none",
    paddingBlock: 0,
    paddingInline: space["--space-16"],
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: color["--bar-edge"],
    fontWeight: type["--weight-medium"],
    color: color["--text-2"],
  },
  split: {
    position: "relative",
    "::after": {
      content: { default: "\"\"", "@media (max-width: 769px)": "none" } as unknown as string,
      position: "absolute",
      top: 0,
      bottom: 0,
      left: "calc(var(--inbox-list) - 1px)",
      width: 1,
      backgroundColor: color["--border-1"],
    },
  },
  find: { display: { default: "none", [media.phone]: "inline-grid" } },
  right: { marginLeft: "auto", display: "flex", gap: space["--space-8"], alignItems: "center" },
  title: {
    fontFamily: type["--font-title"],
    fontSize: part["--bar-title-size"],
    fontWeight: part["--bar-title-weight"],
    letterSpacing: part["--bar-title-spacing"],
  },
  barTitle: { flex: "none", color: color["--text-1"], marginRight: space["--space-4"] },
  scroll: { flex: 1, overflow: "auto" },
  clip: { overflow: "hidden" },
  page: { paddingTop: space["--space-12"], paddingInline: space["--space-8"], paddingBottom: 120 },
  board: { display: "flex", flexDirection: "column", height: "100%", boxSizing: "border-box", paddingBottom: 0 },
});
