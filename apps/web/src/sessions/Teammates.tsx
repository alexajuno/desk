import { observer } from "mobx-react-lite";
import { CHEVRON } from "../ui/icons";
import { elapsed, openSession, useTick } from "./Dock";
import { rowKey, type Mate, type Teammates } from "./mates";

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
      <span className="mates-time">{m.steps ? `${count(m.steps, "step", "steps")} · ` : ""}{elapsed(m.since)}</span>
      <button className="mates-stop" type="button" title="Stop teammate  x" aria-label={`Stop ${m.name}`}
        onClick={(e) => { e.stopPropagation(); void mates.stop(m.name); }}>{STOP_ICON}</button>
    </div>
  );
});

export const TeammatesPanel = observer(function TeammatesPanel({ mates }: { mates: Teammates }) {
  const rows = mates.rows;
  useTick(rows.length > 0);
  if (!rows.length) return null;
  const working = mates.working, idle = mates.list.length - working;
  const state = [working ? `${working} working` : "", idle ? `${idle} idle` : ""].filter(Boolean).join(", ");
  return (
    <section className="mates" aria-label="Teammates">
      <div className="mates-head">
        <span className="mates-title">Teammates</span>
        <span className="mates-state">{state}</span>
        <span className="mates-keys">
          <span>↑↓ select</span>
          <span>Enter open</span>
          <span>x stop</span>
          {mates.steps.length > 0 && (
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => mates.toggleTasks()}>{mates.tasksOn ? "Hide tasks" : "Show tasks"}</button>
          )}
        </span>
      </div>
      <div role="listbox" aria-label="Teammates">
        {rows.map((r) => r.kind === "mate" ? <Row key={rowKey(r)} mates={mates} m={r.mate} /> : (
          <div key={rowKey(r)} className={`mates-row mates-fold${mates.selected === rowKey(r) ? " on" : ""}`} role="option" aria-selected={mates.selected === rowKey(r)}
            onMouseDown={(e) => e.preventDefault()} onClick={() => mates.expand()}>
            <span className="mate-dot idle" aria-hidden="true" />
            <span className="mates-name">{count(r.count, "idle agent", "idle agents")}</span>
            <span className="mates-rest">Enter shows them</span>
            <span className="mates-chev">{CHEVRON}</span>
          </div>
        ))}
      </div>
    </section>
  );
});
