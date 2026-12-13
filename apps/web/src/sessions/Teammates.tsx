import { observer } from "mobx-react-lite";
import { useEffect, useRef } from "react";
import { CHEVRON } from "../ui/icons";
import { elapsed, openSession, useTick } from "./Dock";
import { rowKey, type Mate, type Teammates } from "./mates";
import { IconButton } from "../ui/IconButton";

export const STOP_ICON = (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><rect x="1.25" y="1.25" width="7.5" height="7.5" rx="1.5" /></svg>
);

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function doing(mates: Teammates, m: Mate) {
  if (m.working) {
    if (!m.step) return <span className="mates-rest">Starting</span>;
    const [tool, ...rest] = m.step.split(" ");
    return <><span className="mates-tool">{tool}</span><span className="mates-rest">{rest.join(" ")}</span></>;
  }
  const done = mates.owns(m.name);
  return <span className="mates-rest">{done === "done" ? "Idle, its task is done" : "Idle"}</span>;
}

const Row = observer(function Row({ mates, m }: { mates: Teammates; m: Mate }) {
  const on = mates.selected === m.name;
  return (
    <div className={`mates-row${on ? " on" : ""}`} role="option" aria-selected={on} data-mate={m.name}
      onMouseDown={(e) => e.preventDefault()} onClick={() => openSession(m.session)}>
      <span className={`mate-dot ${m.working ? "working" : "idle"}`} aria-hidden="true" />
      <span className="mates-name">{m.name}</span>
      {doing(mates, m)}
      <span className="mates-time">{elapsed(m.since)}</span>
      <IconButton size="sm" className="mates-stop" type="button" title="Stop teammate  x" label={`Stop ${m.name}`}
        onClick={(e) => { e.stopPropagation(); void mates.stop(m.name); }} icon={STOP_ICON} />
    </div>
  );
});

export const TeammatesList = observer(function TeammatesList({ mates }: { mates: Teammates }) {
  useTick();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector(".mates-row.on")?.scrollIntoView({ block: "nearest" });
  }, [mates.selected]);
  return (
    <div className="mates" role="listbox" aria-label="Teammates" ref={list}>
      {mates.rows.map((r) => r.kind === "mate" ? <Row key={rowKey(r)} mates={mates} m={r.mate} /> : (
        <div key={rowKey(r)} className={`mates-row mates-fold${mates.selected === rowKey(r) ? " on" : ""}`} role="option" aria-selected={mates.selected === rowKey(r)}
          onMouseDown={(e) => e.preventDefault()} onClick={() => mates.expand()}>
          <span className="mate-dot idle" aria-hidden="true" />
          <span className="mates-name">{count(r.count, "idle agent", "idle agents")}</span>
          <span className="mates-chev">{CHEVRON}</span>
        </div>
      ))}
    </div>
  );
});
