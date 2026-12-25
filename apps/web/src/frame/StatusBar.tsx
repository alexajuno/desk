// The bar along the window's bottom, as VS Code's status bar (1 Nov: "a bottom status bar like vs code"): the Help
// menu's ? at its left end, where Linear keeps its Help button ("A. proceed", the user, 2 Nov, on two mockups, over the
// bar under the page only, which hid the ? with the sidebar), and at its right end, the extensions' status bar items
// (store/extensions.ts), as VS Code's extensions put theirs: pool's room, seat's live profile and its numbers. Each
// item is one chip, its name then its text ("for each integration, there should be a single component and just statuses
// in it", the user, 15 Nov), and one with a command is a button that runs it, with no drop-down icon, which made the
// numbers look like the choice ("there is no dropdown right?", the user, 15 Nov). The server sends the items as they
// change. A phone has no bar.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { Fragment } from "react";
import { useLocation } from "react-router";
import { StatusItem, StatusName, StatusText, StatusWord } from "luic";
import { Ring } from "../sessions/Dock";
import { extensions, runCommand, statuses, type BarItem } from "../store/extensions";
import { media } from "../ui/media.stylex";
import { sx } from "../ui/sx";
import { openSearch } from "../search/SearchBox";
import { appAt, railed } from "../app/define";
import { STATUS_NAMES } from "../lib/desk";
import { StateIcon } from "../ui/icons";
import { FootApps } from "./Apps";
import { AsideItem } from "./Aside";
import { countOf } from "../agents/listing";
import { HelpButton } from "./help";

export const StatusBar = observer(function StatusBar() {
  const bare = railed(appAt(useLocation().pathname)).length < 2;
  const left = extensions.bar.filter((i) => i.left), right = extensions.bar.filter((i) => !i.left);
  return (
    <div {...stylex.props(s.bar)}>
      {bare && <FootApps />}
      <Agents />
      {left.map((i) => <Item key={i.id} i={i} />)}
      <span {...sx("status-gap", s.gap)} />
      {right.map((i) => <Item key={i.id} i={i} />)}
      <AsideItem />
      <HelpButton />
    </div>
  );
});

const Agents = observer(function Agents() {
  return (
    <StatusItem title="Agents  G then A" onClick={() => openSearch()}>
      <StatusName>Agents</StatusName>
      {(["review", "running"] as const).filter(countOf).map((status) => (
        <span key={status} title={STATUS_NAMES[status]} {...stylex.props(s.count)}><StateIcon state={status} size={12} />{countOf(status)}</span>
      ))}
    </StatusItem>
  );
});

function Item({ i }: { i: BarItem }) {
  return (
    <StatusItem title={i.tooltip ?? undefined} onClick={i.command ? () => void runCommand(i.command!) : undefined}>
      {i.name && <StatusName>{i.name}</StatusName>}{statuses(i.text).map((t, n) => <Status key={n} text={t} tone={i.tone} />)}
    </StatusItem>
  );
}

// A status as VS Code draws an item's text, $(name) an icon in it, of which desk has one, $(ring-<percent>), a ring of
// what is used; the words before an icon are its word, drawn grey, as "Week" before its ring.
function Status({ text, tone }: { text: string; tone: BarItem["tone"] }) {
  const parts = text.split(/(\$\([\w-]+\))/), icon = parts.findIndex((p) => p.startsWith("$("));
  return (
    <StatusText tone={tone}>
      {parts.map((part, n) => {
        const ring = /^\$\(ring-(\d+)\)$/.exec(part);
        if (ring) return <Ring key={n} percent={Number(ring[1])} />;
        if (part.startsWith("$(") || !part.trim()) return null;
        return n < icon ? <StatusWord key={n}>{part.trim()}</StatusWord> : <Fragment key={n}>{part.trim()}</Fragment>;
      })}
    </StatusText>
  );
}

const s = stylex.create({
  bar: {
    position: "fixed",
    left: 0,
    right: 0,
    bottom: 0,
    display: { default: "flex", [media.phone]: "none" },
    alignItems: "center",
    justifyContent: "flex-end",
    height: "var(--status-bar-h)",
    paddingBlock: 0,
    paddingInline: 9,
    boxSizing: "border-box",
  },
  gap: { flex: 1 },
  count: { display: "inline-flex", alignItems: "center", gap: 4, fontVariantNumeric: "tabular-nums" },
});
