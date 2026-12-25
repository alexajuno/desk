import * as stylex from "@stylexjs/stylex";
import { Bar as PlainBar, BarLink as PlainBarLink, BarTitle as PlainBarTitle, IconButton, Scroll as PlainScroll, type ScrollProps } from "luic";
import type { ReactNode } from "react";
import { openSearch } from "../search/SearchBox";
import { GLYPH } from "./icons";
import { media } from "./media.stylex";
import { join } from "./sx";
import { color } from "./tokens.stylex";

export { BarCrumb, BarMore, BarSep, Page } from "luic";

export function Bar({ crumb, tools, children, split }: { crumb?: ReactNode; tools?: ReactNode; children?: ReactNode; split?: boolean }) {
  return (
    <PlainBar hook="bar" crumb={crumb} xstyle={split && s.split} tools={<>
      {tools}
      <FindButton />
    </>}>{children}</PlainBar>
  );
}

export const FindButton = () => (
  <IconButton label="Agents and search" icon={GLYPH.search} onMouseDown={(e) => e.preventDefault()} onClick={() => openSearch()} xstyle={s.find} />
);

export function BarTitle({ page, xstyle, children }: { page?: boolean; xstyle?: stylex.StyleXStyles; children: ReactNode }) {
  return <PlainBarTitle xstyle={[page && s.pageTitle, xstyle]}>{children}</PlainBarTitle>;
}

export function BarLink({ to, crumb, children }: { to: string; crumb?: boolean; children: ReactNode }) {
  return <PlainBarLink href={to} crumb={crumb}>{children}</PlainBarLink>;
}

export function Scroll({ clip, hook, xstyle, ...rest }: ScrollProps & { clip?: boolean }) {
  return <PlainScroll {...rest} hook={join("scroll", hook)} xstyle={[s.scroll, clip && s.clip, xstyle]} />;
}

const s = stylex.create({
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
  pageTitle: { flex: "0 1 auto", marginRight: 0, color: "inherit" },
  scroll: { minHeight: "auto", scrollbarWidth: "auto", scrollbarColor: "auto" },
  clip: { overflow: "hidden" },
});
