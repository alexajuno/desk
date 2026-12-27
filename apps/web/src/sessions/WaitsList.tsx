import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useState, type ReactNode } from "react";
import { IconButton, PickHead } from "luic";
import { refOf, threadIcon, type LinkedThread } from "../issues/linked";
import { GLYPH, jiraMark, small } from "../ui/icons";
import { media } from "../ui/media.stylex";
import { color, radius, space, type } from "../ui/tokens.stylex";
import { due } from "./time";
import type { Waits, Wake } from "./waits";

export const WaitsList = observer(function WaitsList({ waits }: { waits: Waits }) {
  return (
    <div {...stylex.props(s.list)}>
      {waits.follows.length > 0 && <PickHead>Following</PickHead>}
      {waits.follows.map((t) => <Follow key={t.id} t={t} stop={() => waits.unfollow(t)} />)}
      {waits.wakes.length > 0 && <PickHead>Wakes</PickHead>}
      {waits.wakes.map((w) => <Wakes key={w.name} w={w} stop={() => waits.cancel(w)} />)}
    </div>
  );
});

function Follow({ t, stop }: { t: LinkedThread; stop: () => void }) {
  return (
    <Line stop={stop} label="Stop following">
      <a {...stylex.props(s.body)} href={t.url} target="_blank" rel="noreferrer">
        <span {...stylex.props(s.icon)}>{threadIcon(t) || jiraMark(14)}</span>
        <span {...stylex.props(s.name)}>{refOf(t)}</span>
        <span {...stylex.props(s.title)}>{t.title}</span>
      </a>
    </Line>
  );
}

function Wakes({ w, stop }: { w: Wake; stop: () => void }) {
  const [open, setOpen] = useState(false);
  const title = w.name.replaceAll("-", " ");
  return (
    <>
      <Line stop={stop} label="Cancel this wake">
        <div {...stylex.props(s.body)} role="button" tabIndex={0} aria-expanded={open} onClick={() => setOpen(!open)}>
          <span {...stylex.props(s.icon)}>{small(GLYPH.clock)}</span>
          <span {...stylex.props(s.name)}>{due(w.next)}</span>
          <span {...stylex.props(s.title)}>{title[0].toUpperCase() + title.slice(1)}</span>
        </div>
      </Line>
      {open && <div {...stylex.props(s.message)}>{w.message}</div>}
    </>
  );
}

function Line({ stop, label, children }: { stop: () => void; label: string; children: ReactNode }) {
  return (
    <div {...stylex.props(s.row, stylex.defaultMarker())} onMouseDown={(e) => e.preventDefault()}>
      {children}
      <IconButton size="sm" type="button" xstyle={s.stop} label={label} onClick={stop} icon={small(GLYPH.close)} />
    </div>
  );
}

const s = stylex.create({
  list: { fontSize: type["--font-size-xs"], color: color["--text-3"] },
  row: {
    display: "flex",
    alignItems: "center",
    height: { default: 26, [media.phone]: 36 },
    paddingRight: space["--space-4"],
    borderRadius: radius["--radius-control"],
    backgroundColor: { default: null, ":hover": color["--bg-pop-on"] },
  },
  body: {
    flex: "1 1 0",
    minWidth: 0,
    height: "100%",
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    paddingInline: space["--space-8"],
    whiteSpace: "nowrap",
    color: "inherit",
    textDecoration: "none",
    cursor: "pointer",
  },
  icon: { flex: "none", display: "inline-grid", placeItems: "center", width: 16 },
  name: { flex: "none", fontWeight: type["--weight-medium"], color: color["--text-1"], fontVariantNumeric: "tabular-nums" },
  title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
  stop: { opacity: { default: 0, ":focus-visible": 1, [stylex.when.ancestor(":hover")]: 1, [media.phone]: 1 } },
  message: {
    paddingTop: space["--space-4"],
    paddingBottom: space["--space-8"],
    paddingLeft: 32,
    paddingRight: space["--space-12"],
    lineHeight: "18px",
    color: color["--text-2"],
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },
});
