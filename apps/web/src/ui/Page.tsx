import * as stylex from "@stylexjs/stylex";
import type { HTMLAttributes, ReactNode, Ref } from "react";
import { sx } from "./sx";
import { color, part, size, space, type } from "./tokens.stylex";

type Div = Omit<HTMLAttributes<HTMLDivElement>, "style" | "className"> & { ref?: Ref<HTMLDivElement>; xstyle?: stylex.StyleXStyles };

export function Bar({ crumb, tools, children, split }: { crumb?: ReactNode; tools?: ReactNode; children?: ReactNode; split?: boolean }) {
  return (
    <header {...sx("bar", s.bar, split && s.split)}>
      {crumb}
      {children}
      <span {...stylex.props(s.right)}>{tools}</span>
    </header>
  );
}

export function BarTitle({ page, xstyle, children }: { page?: boolean; xstyle?: stylex.StyleXStyles; children: ReactNode }) {
  return <span {...stylex.props(s.title, !page && s.barTitle, xstyle)}>{children}</span>;
}

export function Scroll({ clip, xstyle, ...rest }: Div & { clip?: boolean }) {
  return <div {...rest} {...sx("scroll", s.scroll, clip && s.clip, xstyle)} />;
}

export function Page({ board, xstyle, ...rest }: Div & { board?: boolean }) {
  return <div {...rest} {...stylex.props(s.page, board && s.board, xstyle)} />;
}

const s = stylex.create({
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
