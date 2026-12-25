import * as stylex from "@stylexjs/stylex";
import { useEffect, useRef } from "react";
import { BareButton, closeMenu, eventPop, type GridBlock, type GridColumn, type MonthDay, MonthGrid, openMenu, TimeGrid, useStore } from "luic";
import { type Day, draft, ended, type Event, go, type Page, present, type Seen, type Told, turn, type Use, USES } from "./page";
import { Entry, type Subject } from "./Entry";
import { display } from "./display";
import { filters, passes } from "./filter";
import { fills } from "./uses";
import { make } from "./view";
import { dateOf, hours, money, NAMES, plus, said, weekday } from "./words";

const FIRST = 360;
const LAST = 1500;
const LAPTOP = 0, PHONE = 1, PLANS = 2;

export function Calendar({ page }: { page: Page }) {
  return page.span === "month" ? <Month page={page} /> : <Hours page={page} />;
}

const seen = (b: Seen, i: number, lane?: number): GridBlock => ({ id: `seen ${lane ?? ""} ${i}`, from: b.from, to: b.to, name: NAMES[b.kind], note: hours(b.to - b.from), fill: fills[b.kind], lane });
const told = (b: Told): GridBlock => ({ id: `told ${b.id}`, from: b.from, to: b.to, name: b.name, note: b.cost ? `${money(b.cost)}, ${hours(b.to - b.from)}` : hours(b.to - b.from), fill: fills[b.kind] });
const event = (e: Event, lane?: number): GridBlock => ({ id: `event ${e.id}`, from: e.from, to: e.to, name: e.name, note: hours(e.to - e.from), detail: e.where, fill: fills.event, planned: true, lane });
const slept = (day: Day): GridBlock[] => day.sleep.map((n) => ({ id: `sleep ${n.from}`, from: n.from, to: n.to, name: "Sleep", note: hours(n.to - n.from), fill: fills.sleep }));

const kindOf = (b: GridBlock) => b.id.startsWith("event ") ? "event" : USES.find((u) => fills[u] === b.fill)!;

function useShows() {
  const filter = useStore(filters.time), d = useStore(display.store);
  return (kind: string) => passes(filter, kind) && (d.sleep || kind !== "sleep") && (d.events || kind !== "event");
}

function column(day: Day, page: Page, shows: (kind: string) => boolean): GridColumn {
  const alone = page.span === "day", plans = day.events.length > 0;
  return {
    key: day.day, name: said(day.day, { weekday: "long", day: "numeric", month: "long" }), today: day.day === page.today, allDay: shows("event") ? day.allDay : [],
    head: <BareButton onClick={() => go("day", day.day)} xstyle={s.head}>{weekday(day.day)} {dateOf(day.day).getDate()}</BareButton>,
    lanes: alone ? [{ name: "Laptop", share: 3 }, { name: "Phone", share: 2 }, ...(plans ? [{ name: "Calendar", share: 2 }] : [])] : undefined,
    blocks: [
      ...(alone ? [...day.laptop.map((b, i) => seen(b, i, LAPTOP)), ...day.phone.map((b, i) => seen(b, i, PHONE))] : day.both.map((b, i) => seen(b, i))),
      ...slept(day), ...day.told.map(told), ...day.events.map((e) => event(e, alone ? PLANS : undefined)),
    ].map((b) => ({ ...b, hidden: !shows(kindOf(b)) })),
  };
}

function subjectOf(day: Day, block: GridBlock): Subject {
  const [kind, ...rest] = block.id.split(" "), id = rest.join(" "), span = { column: day.day, from: block.from, to: block.to };
  if (kind === "told") return { kind, span, told: day.told.find((t) => String(t.id) === id)! };
  if (kind === "event") return { kind, span, event: day.events.find((e) => e.id === id)! };
  if (kind === "sleep") return { kind, span, id: day.sleep.find((n) => String(n.from) === id)!.id };
  const [lane, at] = rest, from = lane === String(LAPTOP) ? day.laptop : lane === String(PHONE) ? day.phone : day.both;
  return { kind: "seen", span, seen: from[Number(at)] };
}

const holds = (subject: Subject) => (subject.kind === "seen" ? subject.seen : subject.kind === "told" ? subject.told : null)?.held.length;

const LEAST = 34, AHEAD = 80;

function Hours({ page: p }: { page: Page }) {
  const drawn = useStore(draft), box = useRef<HTMLDivElement>(null), shows = useShows(), { weekends } = useStore(display.store), by = useStore(turn);
  const days = weekends || p.span === "day" ? p.days : p.days.filter((d) => dateOf(d.day).getDay() % 6);
  const open = (subject: Subject, at: Element) => openMenu({ anchor: at, beside: true, xstyle: holds(subject) ? s.card : eventPop.box, items: () => [], render: () => <Entry subject={subject} done={closeMenu} /> });
  useEffect(() => {
    const line = box.current?.querySelector("[data-now]");
    if (line && line.getBoundingClientRect().bottom > box.current!.getBoundingClientRect().bottom - AHEAD) line.scrollIntoView({ block: "center" });
  }, []);
  return (
    <div ref={box} {...stylex.props(s.whole)}>
      <TimeGrid fit turn={by} label={p.span === "day" ? "The day" : "The week"} columns={days.map((d) => column(d, p, shows))} first={FIRST} last={LAST} hour={LEAST} now={present(p) ? p.minute : undefined}
        draft={drawn && { ...drawn, fill: ended(drawn.column, drawn.to) ? fills[drawn.use] : fills.event }} onDraft={(span) => { draft.set({ ...span, name: "", use: "leisure" }); make("event"); }}
        onOpen={(block, c, at) => open(subjectOf(p.days.find((d) => d.day === c.key)!, block), at)} />
    </div>
  );
}

const AWAKE = USES.filter((u): u is Exclude<Use, "sleep"> => u !== "sleep");

function Month({ page }: { page: Page }) {
  const shows = useShows(), by = useStore(turn);
  const before = (dateOf(page.from).getDay() + 6) % 7, cells = Math.ceil((before + page.days.length) / 7) * 7, first = plus(page.from, -before);
  const days = Array.from({ length: cells }, (_, i): MonthDay => {
    const key = plus(first, i), day = page.days.find((d) => d.day === key);
    return {
      key, name: said(key, { weekday: "long", day: "numeric", month: "long" }), date: dateOf(key).getDate(), out: !day, today: key === page.today,
      items: day ? [
        ...AWAKE.filter((u) => day.total[u] >= 15 && shows(u)).map((u) => ({ id: u, name: NAMES[u], note: hours(day.total[u]), fill: fills[u] })),
        ...day.told.filter((t) => shows(t.kind)).map((t) => ({ id: `told ${t.id}`, name: t.name, note: t.cost ? money(t.cost) : hours(t.to - t.from), fill: fills[t.kind] })),
        ...(shows("event") ? [...day.allDay.map((name) => ({ id: `all ${name}`, name, fill: fills.event, planned: true })), ...day.events.map((e) => ({ id: e.id, name: e.name, fill: fills.event, planned: true }))] : []),
      ] : [],
    };
  });
  return <MonthGrid fit turn={by} label="The month" heads={days.slice(0, 7).map((d) => weekday(d.key))} days={days} onOpen={(d) => go("day", d.key)} />;
}

const s = stylex.create({
  whole: { height: "100%" },
  card: { width: 360, maxWidth: "calc(100vw - 16px)", paddingBottom: 0 },
  head: { color: "inherit", font: "inherit", textAlign: "left", overflow: "hidden", textOverflow: "ellipsis" },
});
