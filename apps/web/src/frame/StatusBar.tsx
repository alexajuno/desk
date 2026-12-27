// The bar along the window's bottom, as VS Code's status bar (1 Nov: "a bottom status bar like vs code"): at its
// right end, the extensions' status bar items (store/extensions.ts), as VS Code's extensions put theirs. Each item is
// one chip, its name then its text ("for each integration, there should be a single component and just statuses in
// it", the user, 15 Nov), and one with a command is a button that runs it, with no drop-down icon, which made the numbers
// look like the choice ("there is no dropdown right?", the user, 15 Nov). The server sends the items as they change.
// It is there only while it holds one, and never on a phone; how many agents wait or work is in each head (ui/Page.tsx).
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { Fragment } from "react";
import { useLocation } from "react-router";
import { StatusItem, StatusName, StatusText, StatusWord } from "luic";
import { Ring } from "../sessions/Dock";
import { extensions, runCommand, statuses, type BarItem } from "../store/extensions";
import { media } from "../ui/media.stylex";
import { sx } from "../ui/sx";
import { appAt } from "../app/define";
import { AsideItem } from "./Aside";

export const StatusBar = observer(function StatusBar() {
  const { chat } = appAt(useLocation().pathname);
  const left = extensions.bar.filter((i) => i.left), right = extensions.bar.filter((i) => !i.left);
  if (!extensions.bar.length && !chat) return null;
  return (
    <div {...sx("status-bar", s.bar)}>
      {left.map((i) => <Item key={i.id} i={i} />)}
      <span {...sx("status-gap", s.gap)} />
      {right.map((i) => <Item key={i.id} i={i} />)}
      <AsideItem />
    </div>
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
});
