import { useEffect, useState } from "react";
import { Button, CreateCard, CreateChip, CreateForm, CreateHint, CreateNote, type CreateTab, CreateTitle, datePicker, GLYPH, type MenuItem, openMenu, Swatch, TimeField, toggled, useStore } from "luic";
import { keep } from "./Entry";
import { draft, type Draft, ended, type Line, spend, unspend, unwish, type Use, USES, wish } from "./page";
import { fills, lineFills } from "./uses";
import { made, make, type Making, making, saved } from "./view";
import { dayOf, lasting, LINES, NAMES, said } from "./words";

const TABS: CreateTab<Making>[] = [
  { key: "event", name: "Event", icon: GLYPH.calendar }, { key: "spend", name: "Spend", icon: GLYPH.receipt }, { key: "wish", name: "Wish", icon: GLYPH.star },
];
const SPENT: Line[] = ["food", "shopping", "going_out"];
const LASTS: [number, string][] = [[1 / 12, "a month"], [0.5, "half a year"], [1, "a year"], [2, "2 years"], [3, "3 years"], [5, "5 years"], [10, "10 years"]];
const DAY = 1440, MORNING = 360;
const dated = (day: string) => (day === dayOf(new Date()) ? "Today" : said(day, { weekday: "short", day: "numeric", month: "short" }));

export function Create() {
  const kind = useStore(making), [last, setLast] = useState<Making>("event"), [round, setRound] = useState(0), [name, setName] = useState("");
  if (kind && kind !== last) setLast(kind);
  useEffect(() => { if (!kind) { setName(""); setRound((n) => n + 1); } }, [kind]);
  const tab = kind ?? last, given = { name, setName };
  return (
    <CreateCard open={kind !== null} label="Create new" tabs={TABS} tab={tab} onTab={make} onClose={made}>
      {tab === "event" ? <Event key={round} {...given} /> : tab === "spend" ? <Spend key={round} {...given} /> : <Wish key={round} {...given} />}
    </CreateCard>
  );
}

type Named = { name: string; setName: (name: string) => void };

function useSending() {
  const [busy, setBusy] = useState(false), [fault, setFault] = useState("");
  return { busy, fault, run: (what: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setFault("");
    what().then(made, (error: Error) => { setFault(error.message); setBusy(false); });
  } };
}

const menu = (at: Element, items: MenuItem[]) => { if (!toggled(at)) openMenu({ anchor: at, width: 200, items: () => items }); };

function Event({ name, setName }: Named) {
  const drawn = useStore(draft), [held, setHeld] = useState<Draft | null>(drawn), { busy, fault, run } = useSending();
  if (drawn && drawn !== held) setHeld(drawn);
  const d = drawn ?? held;
  if (!d) return null;
  const past = ended(d.column, d.to), change = (to: Partial<Draft>) => draft.set({ ...d, ...to }), title = name.trim();
  const from = (minute: number) => { const at = minute < MORNING ? minute + DAY : minute; change({ from: at, to: at + d.to - d.from }); };
  const to = (minute: number) => { let at = minute; while (at <= d.from) at += DAY; change({ to: at }); };
  return (
    <CreateForm fault={fault} onSubmit={() => { if (title) run(() => keep({ ...d, name: title })); }}
      chips={<>
        {past && <CreateChip icon={<Swatch fill={fills[d.use]} />} title="Change the use" onClick={(e) => menu(e.currentTarget, USES.map((use: Use) => ({ label: NAMES[use], icon: <Swatch fill={fills[use]} />, current: use === d.use, run: () => change({ use }) })))}>{NAMES[d.use]}</CreateChip>}
        <CreateChip icon={GLYPH.calendar} title="Change the day" onClick={(e) => { if (!toggled(e.currentTarget)) datePicker({ anchor: e.currentTarget, title: "Day", current: d.column, kinds: ["day"], needed: true, set: (day) => { if (day) change({ column: day }); } }); }}>{dated(d.column)}</CreateChip>
        <CreateChip icon={GLYPH.clock}><TimeField label="From" minute={d.from} onChange={from} disabled={busy} /><span aria-hidden="true">–</span><TimeField label="To" minute={d.to} onChange={to} disabled={busy} /><CreateHint>{lasting(d.to - d.from)}</CreateHint></CreateChip>
      </>}
      foot={<Button type="submit" size="sm" variant="primary" disabled={busy || !title}>{past ? "Save hours" : "Create event"}</Button>}>
      <CreateTitle autoFocus aria-label="Name" placeholder={past ? "What was it?" : "Event name"} value={name} onChange={(e) => { setName(e.target.value); change({ name: e.target.value }); }} />
      {!past && <CreateNote aria-label="Place" placeholder="Add a place…" value={d.where ?? ""} onChange={(e) => change({ where: e.target.value })} />}
    </CreateForm>
  );
}

function Spend({ name, setName }: Named) {
  const [price, setPrice] = useState(""), [line, setLine] = useState<Line>("food"), [day, setDay] = useState(dayOf(new Date())), { busy, fault, run } = useSending(), title = name.trim();
  const add = async () => {
    const now = new Date(), at = day === dayOf(now) ? `${day}T${now.toTimeString().slice(0, 5)}` : `${day}T12:00`, { id } = await spend({ name: title, price, line, at });
    await saved(`Added ${title}`, () => unspend(id));
  };
  return (
    <CreateForm fault={fault} onSubmit={() => { if (title && price.trim()) run(add); }}
      chips={<>
        <CreateChip icon={<Swatch fill={lineFills[line]} />} title="Change the budget" onClick={(e) => menu(e.currentTarget, SPENT.map((l) => ({ label: LINES[l], icon: <Swatch fill={lineFills[l]} />, current: l === line, run: () => setLine(l) })))}>{LINES[line]}</CreateChip>
        <CreateChip icon={GLYPH.calendar} title="Change the day" onClick={(e) => { if (!toggled(e.currentTarget)) datePicker({ anchor: e.currentTarget, title: "Day", current: day, kinds: ["day"], needed: true, set: (to) => { if (to) setDay(to); } }); }}>{dated(day)}</CreateChip>
      </>}
      foot={<Button type="submit" size="sm" variant="primary" disabled={busy || !title || !price.trim()}>Add spend</Button>}>
      <CreateTitle autoFocus aria-label="Name" placeholder="What did you pay for?" value={name} onChange={(e) => setName(e.target.value)} />
      <CreateNote aria-label="Amount" placeholder="How much, such as 45k" value={price} onChange={(e) => setPrice(e.target.value)} />
    </CreateForm>
  );
}

function Wish({ name, setName }: Named) {
  const [price, setPrice] = useState(""), [lasts, setLasts] = useState(3), { busy, fault, run } = useSending(), title = name.trim();
  const add = async () => { const { id } = await wish({ name: title, price, lasts }); await saved(`Added ${title} to your wishes`, () => unwish(id)); };
  return (
    <CreateForm fault={fault} onSubmit={() => { if (title && price.trim()) run(add); }}
      chips={<CreateChip icon={GLYPH.clock} title="How long you will use it" onClick={(e) => menu(e.currentTarget, LASTS.map(([years, label]) => ({ label: `Lasts ${label}`, current: years === lasts, run: () => setLasts(years) })))}>Lasts {LASTS.find(([years]) => years === lasts)![1]}</CreateChip>}
      foot={<Button type="submit" size="sm" variant="primary" disabled={busy || !title || !price.trim()}>Add wish</Button>}>
      <CreateTitle autoFocus aria-label="Name" placeholder="What do you want?" value={name} onChange={(e) => setName(e.target.value)} />
      <CreateNote aria-label="Price" placeholder="Its price, such as 1.2m" value={price} onChange={(e) => setPrice(e.target.value)} />
    </CreateForm>
  );
}
