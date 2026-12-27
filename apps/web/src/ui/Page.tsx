import * as stylex from "@stylexjs/stylex";
import { Bar as PlainBar, BarLink as PlainBarLink, BarTitle as PlainBarTitle, IconButton, QuietButton, Scroll as PlainScroll, type ScrollProps } from "luic";
import { observer } from "mobx-react-lite";
import type { ReactNode } from "react";
import { countOf } from "../agents/listing";
import { STATUS_NAMES } from "../lib/rein";
import { openSearch } from "../search/SearchBox";
import { GLYPH, StateIcon } from "./icons";
import { media } from "luic/media.stylex";
import { join } from "./sx";
import { color, space, type } from "luic/tokens.stylex";

export { BarCrumb, BarMore, BarSep, Page } from "luic";

export function Bar({ crumb, tools, children, split }: { crumb?: ReactNode; tools?: ReactNode; children?: ReactNode; split?: boolean }) {
  return (
    <PlainBar hook="bar" crumb={crumb} xstyle={[s.bar, split && s.split]} tools={<>
      {tools}
      <FindButton />
    </>}>{children}</PlainBar>
  );
}

// The way to the agents, at the right end of every head: how many wait for you and how many work, and the search's icon
// when none do, or on a phone, whose head has no room for the numbers. With `wider`, a phone shows neither.
export const FindButton = observer(function FindButton({ wider }: { wider?: boolean }) {
  const counts = (["review", "running"] as const).map((status) => ({ status, n: countOf(status) })).filter((c) => c.n);
  return (
    <>
      {!(wider && counts.length) && (
        <IconButton label="Agents and search" title="Agents and search  Ctrl K" icon={GLYPH.search} onMouseDown={(e) => e.preventDefault()} onClick={() => openSearch()} xstyle={counts.length ? s.find : wider && s.wider} />
      )}
      {counts.length > 0 && (
        <QuietButton kind="head" title="Agents  Ctrl K" onClick={() => openSearch()} xstyle={s.counts}>
          {counts.map(({ status, n }) => <span key={status} aria-label={`${n} ${STATUS_NAMES[status]}`} {...stylex.props(s.count)}><StateIcon state={status} size={14} />{n}</span>)}
        </QuietButton>
      )}
    </>
  );
});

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
  bar: { paddingRight: { default: space["--space-8"], [media.phone]: space["--space-16"] } },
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
  wider: { display: { default: null, [media.phone]: "none" } },
  counts: { display: { default: "inline-flex", [media.phone]: "none" }, gap: space["--space-10"], fontSize: type["--font-size-xs"], fontVariantNumeric: "tabular-nums", color: { default: color["--text-3"], ":hover": color["--text-1"] } },
  count: { display: "inline-flex", alignItems: "center", gap: space["--space-4"] },
  pageTitle: { flex: "0 1 auto", marginRight: 0, color: "inherit" },
  scroll: { minHeight: "auto", scrollbarWidth: "auto", scrollbarColor: "auto" },
  clip: { overflow: "hidden" },
});
