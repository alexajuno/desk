import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, useRef } from "react";
import { IconButton } from "luic";
import { CHEVRON, StateIcon } from "../ui/icons";
import { elapsed, openSession, useTick } from "./Dock";
import { rowKey, type Mate, type Teammates } from "./mates";
import { color, radius, space, type } from "../ui/tokens.stylex";

export const STOP_ICON = (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><rect x="1.25" y="1.25" width="7.5" height="7.5" rx="1.5" /></svg>
);

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const standing = (working: boolean, done = false) => (working ? "running" : done ? "done" : "todo");

function doing(mates: Teammates, m: Mate) {
  if (m.working) {
    if (!m.step) return <span {...stylex.props(s.rest)}>Starting</span>;
    const [tool, ...rest] = m.step.split(" ");
    return <><span {...stylex.props(s.tool)}>{tool}</span><span {...stylex.props(s.rest)}>{rest.join(" ")}</span></>;
  }
  return <span {...stylex.props(s.rest)}>{mates.owns(m.name) === "done" ? "Idle, its task is done" : "Idle"}</span>;
}

const Row = observer(function Row({ mates, m }: { mates: Teammates; m: Mate }) {
  const on = mates.selected === m.name;
  return (
    <div {...stylex.props(s.row, on && s.on, stylex.defaultMarker())} role="option" aria-selected={on} data-mate={m.name}
      onMouseDown={(e) => e.preventDefault()} onClick={() => openSession(m.session)}>
      <StateIcon state={standing(m.working, mates.owns(m.name) === "done")} xstyle={s.state} />
      <span {...stylex.props(s.name)}>{m.name}</span>
      {doing(mates, m)}
      <span {...stylex.props(s.time, on && s.timeOn)}>{elapsed(m.since)}</span>
      <IconButton size="sm" xstyle={[s.stop, on && s.stopOn]} type="button" title="Stop teammate  x" label={`Stop ${m.name}`}
        onClick={(e) => { e.stopPropagation(); void mates.stop(m.name); }} icon={STOP_ICON} />
    </div>
  );
});

export const TeammatesList = observer(function TeammatesList({ mates }: { mates: Teammates }) {
  useTick();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [mates.selected]);
  return (
    <div {...stylex.props(s.mates)} role="listbox" aria-label="Teammates" ref={list}>
      {mates.rows.map((r) => r.kind === "mate" ? <Row key={rowKey(r)} mates={mates} m={r.mate} /> : (
        <div key={rowKey(r)} {...stylex.props(s.row, mates.selected === rowKey(r) && s.on)} role="option" aria-selected={mates.selected === rowKey(r)}
          onMouseDown={(e) => e.preventDefault()} onClick={() => mates.expand()}>
          <StateIcon state={standing(false)} xstyle={s.state} />
          <span {...stylex.props(s.name, s.foldName)}>{count(r.count, "idle agent", "idle agents")}</span>
          <span {...stylex.props(s.chev)}>{CHEVRON}</span>
        </div>
      ))}
    </div>
  );
});

const s = stylex.create({
  mates: { fontSize: type["--font-size-xs"], color: color["--text-3"] },
  row: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    height: 26,
    paddingBlock: 0,
    paddingInline: space["--space-8"],
    borderRadius: radius["--radius-control"],
    whiteSpace: "nowrap",
    cursor: "pointer",
    backgroundColor: { default: null, ":hover": color["--bg-pop-on"] },
  },
  on: { backgroundColor: color["--bg-pop-on"] },
  name: { flex: "none", fontWeight: type["--weight-medium"], color: color["--text-1"] },
  state: { flex: "none" },
  foldName: { color: color["--text-2"] },
  tool: { flex: "none", color: color["--text-2"] },
  rest: { flex: "0 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", color: color["--text-3"] },
  time: {
    flex: "none",
    marginLeft: "auto",
    fontVariantNumeric: "tabular-nums",
    visibility: { default: null, [stylex.when.ancestor(":hover")]: "hidden" },
  },
  timeOn: { visibility: "hidden" },
  chev: { display: "inline-flex", flex: "none", marginLeft: "auto" },
  stop: { position: "absolute", top: 1, right: 4, opacity: { default: 0, [stylex.when.ancestor(":hover")]: 1 } },
  stopOn: { opacity: 1 },
});
