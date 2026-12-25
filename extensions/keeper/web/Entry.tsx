import * as stylex from "@stylexjs/stylex";
import { type ReactNode, useEffect, useState } from "react";
import { Button, EventCard, EventLine, EventName, EventWhen, GLYPH, type GridSpan, IconButton, inField, pressed, Swatch, SwatchPick } from "luic";
import { color, space, type } from "luic/tokens.stylex";
import { type Draft, drop, ended, type Event, plan, takeBack, tell, type Told, type Use, USES } from "./page";
import { fills } from "./uses";
import { saved } from "./view";
import { lasting, money, NAMES, said, stamp } from "./words";

export type Subject = { span: GridSpan } & (
  { kind: "seen"; use: Use; name: string } | { kind: "sleep"; id: number | null } | { kind: "told"; told: Told } | { kind: "event"; event: Event }
);

const MORNING = 360;
const PICKS = USES.map((use) => ({ key: use, name: NAMES[use], fill: fills[use] }));

export async function keep({ column, from, to, name: typed, use, where = "" }: Draft) {
  const start = stamp(column, from), end = stamp(column, to), name = typed.trim();
  if (ended(column, to)) {
    const { id } = await tell({ start, end, use, name });
    return saved(`Saved ${name}`, () => takeBack(id));
  }
  const { id } = await plan({ start, end, name, where: where.trim() || undefined });
  return saved(`Added ${name} to the calendar`, () => drop(id));
}

async function removeTold(id: number, name: string) {
  const was = await takeBack(id);
  await saved(`Removed ${name}`, () => tell(was));
}

async function removeEvent(e: Event) {
  await drop(e.id);
  await saved(`Removed ${e.name} from the calendar`, () => plan({ start: e.start, end: e.end, name: e.name, where: e.where }));
}

export function Entry({ subject, done }: { subject: Subject; done: () => void }) {
  const { kind, span } = subject, past = ended(span.column, span.to);
  if (kind === "told") return <Kept name={subject.told.name} span={span} done={done} use={subject.told.kind} cost={subject.told.cost} remove={() => removeTold(subject.told.id, subject.told.name)} />;
  if (kind === "sleep" && subject.id !== null) return <Kept name="Sleep" span={span} done={done} use="sleep" remove={() => removeTold(subject.id!, "sleep")} />;
  if (kind === "event") {
    const { event } = subject, remove = event.added ? () => removeEvent(event) : undefined;
    return past ? <Drawn first={{ ...span, name: event.name, use: "leisure" }} done={done} remove={remove} /> : <Kept name={event.name} span={span} done={done} where={event.where} remove={remove} />;
  }
  if (kind === "seen") return <Drawn first={{ ...span, name: subject.name, use: subject.use }} done={done} />;
  return <Drawn first={{ ...span, name: "Sleep", use: "sleep" }} done={done} />;
}

function useSending(done: () => void) {
  const [busy, setBusy] = useState(false), [fault, setFault] = useState("");
  const run = (what: () => Promise<unknown>) => {
    setBusy(true);
    setFault("");
    what().then(done, (error: Error) => { setFault(error.message); setBusy(false); });
  };
  return { busy, fault, run };
}

const dated = (span: GridSpan) => said(span.column, { weekday: "short", day: "numeric", month: "short" });

function Kept({ name, span, use, cost, where, remove, done }: { name: string; span: GridSpan; use?: Use; cost?: number; where?: string; remove?: () => Promise<unknown>; done: () => void }) {
  const { busy, fault, run } = useSending(done);
  useEffect(() => {
    if (!remove) return;
    const onKey = (e: KeyboardEvent) => { if (pressed(e) === "⌫" && !inField(e)) { e.preventDefault(); run(remove); } };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  const says: ReactNode = use ? <><Swatch fill={fills[use]} />{NAMES[use]}{cost ? <span {...stylex.props(s.cost)}>{money(cost)}</span> : null}</> : <>{GLYPH.calendar}Google Calendar</>;
  return (
    <EventCard fault={fault} foot={<><span {...stylex.props(s.kind)}>{says}</span>{remove && <IconButton size="sm" label="Remove" title="Remove  ⌫" icon={GLYPH.trash} disabled={busy} onClick={() => run(remove)} />}</>}>
      <EventName readOnly aria-label="Name" title={name} value={name} />
      <EventWhen day={dated(span)} from={span.from} to={span.to} length={lasting(span.to - span.from)} />
      {where && <EventLine icon={GLYPH.pin}>{where}</EventLine>}
    </EventCard>
  );
}

function Drawn({ first, remove, done }: { first: Draft; remove?: () => Promise<unknown>; done: () => void }) {
  const [draft, setDraft] = useState(first), { busy, fault, run } = useSending(done), past = ended(draft.column, draft.to);
  const change = (to: Partial<Draft>) => setDraft({ ...draft, ...to });
  return (
    <EventCard fault={fault} onSubmit={() => { if (draft.name.trim() && !busy) run(() => keep(draft)); }} foot={<>
      {past ? <SwatchPick label="Use" options={PICKS} value={draft.use} onPick={(use) => change({ use })} disabled={busy} /> : <span {...stylex.props(s.kind)}>{GLYPH.calendar}Google Calendar</span>}
      <span {...stylex.props(s.acts)}>
        {remove && <IconButton size="sm" label="Remove" icon={GLYPH.trash} disabled={busy} onClick={() => run(remove)} />}
        <Button type="submit" size="sm" variant="primary" disabled={busy || !draft.name.trim()}>{past ? "Save" : "Create"}</Button>
      </span>
    </>}>
      <EventName autoFocus={!first.name} aria-label="Name" placeholder={past ? "What was it?" : "Event name"} value={draft.name} onChange={(e) => change({ name: e.target.value })} />
      <EventWhen day={dated(draft)} from={draft.from} to={draft.to} length={lasting(draft.to - draft.from)} morning={MORNING} onChange={(from, to) => change({ from, to })} disabled={busy} />
    </EventCard>
  );
}

const s = stylex.create({
  kind: { display: "inline-flex", alignItems: "center", gap: space["--space-6"], minWidth: 0, paddingInline: space["--space-4"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-medium"], color: color["--text-2"], whiteSpace: "nowrap" },
  cost: { marginLeft: space["--space-6"], fontWeight: type["--weight-regular"], color: color["--text-3"] },
  acts: { display: "inline-flex", alignItems: "center", gap: space["--space-4"] },
});
