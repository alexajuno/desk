// Linear's date picker, as its project's Target date chip opens it, measured on linear.app on 2026-10-20 at 2x, dark: a
// 304px popover with its name over a box that reads a typed date ("Try: May 2027, Q4, 20/05/2027"), then five pills,
// Day, Month, Quarter, Half-year and Year, over what each picks from: a month's calendar, Mondays first, or each year's
// months, quarters or halves, or the years. A project's dates take any of them; an issue's due date only a day (kinds),
// with desk's own box beside the first for a time (time). The app reads what was typed as the server does
// (lib/periods.ts), so a pick and a typed date reach set in one form.
import * as stylex from "@stylexjs/stylex";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { clock, clockOf, dayText, monthText, MONTH_NAMES, parse, period } from "../lib/periods";
import { keyOf } from "../lib/keys";
import { closeMenu, openMenu } from "./menu";
import { sx } from "./sx";
import { toast } from "./toast";
import { color, radius, space, type } from "./tokens.stylex";

export type Kind = "day" | "month" | "quarter" | "half" | "year";
const KINDS: [Kind, string][] = [["day", "Day"], ["month", "Month"], ["quarter", "Quarter"], ["half", "Half-year"], ["year", "Year"]];
const WEEK = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

export interface DateOptions {
  anchor: Element;
  title: string; // Target date, Start date, Due date
  current: string | null;
  kinds?: Kind[];
  time?: boolean;
  set: (text: string | null) => unknown; // null takes the date out
  onClose?: () => void;
}

export function datePicker(o: DateOptions) {
  openMenu({ anchor: o.anchor, onClose: o.onClose, className: "date-pick", items: () => [], render: () => <DatePick o={o} /> });
}

export function DatePick({ o, focus = true }: { o: Omit<DateOptions, "anchor">; focus?: boolean }) {
  const kinds = o.kinds ?? KINDS.map(([k]) => k);
  const was = period(o.current), today = new Date();
  const [kind, setKind] = useState<Kind>(was && kinds.includes(was.kind) ? was.kind : kinds[0]);
  const [month, setMonth] = useState(() => { const d = was?.start ?? today; return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [typed, setTyped] = useState("");
  const composing = useRef(false);
  const [time, setTime] = useState(was?.at ? clock(was.at) : "");
  const pick = (text: string | null) => { closeMenu(); o.set(text); };
  const on = (text: string) => o.current === text;
  const onDay = (text: string) => o.current?.slice(0, 10) === text;
  const timeRead = () => {
    const read = time.trim() ? clockOf(time) : "";
    if (read === null) toast(`“${time.trim()}” is no time: try 20:00 or 8pm`);
    return read;
  };
  const pickDay = (text: string) => {
    const at = o.time ? timeRead() : "";
    if (at !== null) pick(at ? `${text}T${at}` : text);
  };
  const enterDate = () => {
    if (!typed.trim()) return;
    const found = parse(typed), p = period(found);
    if (!found || !p || !kinds.includes(p.kind) || (p.at && !o.time))
      toast(`“${typed.trim()}” is no ${kinds.length > 1 ? "date" : "day"}: try ${kinds.length > 1 ? "May 2027, Q4 or 20/05/2027" : "20/05/2027 or Nov 8"}`);
    else if (p.kind === "day" && !p.at) pickDay(found);
    else pick(found);
  };
  const enterTime = () => {
    if (typed.trim()) return enterDate();
    const at = timeRead();
    if (at === null) return;
    if (was) return pickDay(dayText(was.start));
    if (!at) return;
    const now = new Date(), tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    pickDay(dayText(at > clock(now) ? now : tomorrow));
  };
  const entered = (run: () => void) => (e: KeyboardEvent) => {
    if (keyOf(e) !== "Enter" || composing.current || e.nativeEvent.isComposing) return;
    e.preventDefault();
    run();
  };
  const typing = { onCompositionStart: () => { composing.current = true; }, onCompositionEnd: () => { composing.current = false; } };
  const years = [0, 1, 2].map((n) => today.getFullYear() + n);

  // The month's calendar: whole weeks, Monday first, the days outside it greyed.
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const lead = (first.getDay() + 6) % 7;
  const days = Array.from({ length: Math.ceil((lead + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7) * 7 },
    (_, n) => new Date(month.getFullYear(), month.getMonth(), n - lead + 1));
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();

  const cell = (text: string, label: string) => (
    <button key={text} type="button" {...stylex.props(s.cell, on(text) && s.cellOn)} onClick={() => pick(text)}>{label}</button>
  );
  const grid = (columns: 2 | 3 | 4, cells: ReactNode[]) => <div {...stylex.props(s.grid, s[`cols${columns}`])}>{cells}</div>;

  return (
    <div className="date-pick-in">
      <div {...sx("date-pick-head", s.head)}>
        <div {...stylex.props(s.fields)}>
          <label {...stylex.props(s.dateField)}>
            <span {...stylex.props(s.label)}>{o.title}</span>
            <input {...stylex.props(s.input)} autoFocus={focus} type="text" placeholder={kinds.length > 1 ? "Try: May 2027, Q4, 20/05/2027" : "Try: 20/05/2027, Nov 8"} value={typed}
              onChange={(e) => setTyped(e.target.value)} {...typing} onKeyDown={entered(enterDate)} />
          </label>
          {o.time && (
            <label {...stylex.props(s.timeField)}>
              <span {...stylex.props(s.label)}>Time</span>
              <input {...stylex.props(s.input)} type="text" placeholder="20:00" value={time} onChange={(e) => setTime(e.target.value)} {...typing} onKeyDown={entered(enterTime)} />
            </label>
          )}
        </div>
        {kinds.length > 1 && (
          <div {...stylex.props(s.kinds)}>
            {KINDS.filter(([k]) => kinds.includes(k)).map(([k, label]) => (
              <button key={k} type="button" {...stylex.props(s.kind, k === kind && s.kindOn)} onClick={() => setKind(k)}>{label}</button>
            ))}
          </div>
        )}
      </div>
      <div {...stylex.props(s.body)}>
        {kind === "day" && (
          <>
            <div {...stylex.props(s.calHead)}>
              <span {...stylex.props(s.month)}>{`${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][month.getMonth()]} ${month.getFullYear()}`}</span>
              <button type="button" {...stylex.props(s.step)} aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
                <svg width="16" height="16" viewBox="0 0 16 16"><path d="M10 4L6 8l4 4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
              <button type="button" {...stylex.props(s.step)} aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
                <svg width="16" height="16" viewBox="0 0 16 16"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
            </div>
            <div {...stylex.props(s.cal)}>
              {WEEK.map((w, n) => <span key={w} {...stylex.props(s.week, n > 4 && s.weekendHead)}>{w}</span>)}
              {days.map((d, n) => {
                const out = d.getMonth() !== month.getMonth(), now = same(d, today), picked = onDay(dayText(d));
                return (
                  <button key={n} type="button" {...stylex.props(s.day, n % 7 > 4 ? s.weekend : s.weekday, out && s.dayOut, stylex.defaultMarker())}
                    onClick={() => pickDay(dayText(d))}><span {...stylex.props(s.dayMark, out && s.markOut, now && s.markToday, picked && s.markOn)}>{d.getDate()}</span></button>
                );
              })}
            </div>
          </>
        )}
        {kind === "month" && years.map((y) => (
          <div key={y} {...stylex.props(s.year)}><span {...stylex.props(s.yearName)}>{y}</span>{grid(3, MONTH_NAMES.map((name, m) => cell(monthText(y, m), name)))}</div>
        ))}
        {kind === "quarter" && years.map((y) => (
          <div key={y} {...stylex.props(s.year)}><span {...stylex.props(s.yearName)}>{y}</span>{grid(4, [1, 2, 3, 4].map((q) => cell(`${y}-Q${q}`, `Q${q}`)))}</div>
        ))}
        {kind === "half" && years.map((y) => (
          <div key={y} {...stylex.props(s.year)}><span {...stylex.props(s.yearName)}>{y}</span>{grid(2, [1, 2].map((h) => cell(`${y}-H${h}`, `H${h}`)))}</div>
        ))}
        {kind === "year" && (
          <div {...stylex.props(s.year)}>{grid(3, [0, 1, 2, 3, 4, 5].map((n) => cell(String(today.getFullYear() + n), String(today.getFullYear() + n))))}</div>
        )}
        {o.current && <button type="button" {...stylex.props(s.clear)} onClick={() => pick(null)}>Remove date</button>}
      </div>
    </div>
  );
}

const small = { fontFamily: type["--font"], fontSize: type["--font-size-xs"], lineHeight: "normal" } as const;
const unbutton = { borderWidth: 0, borderStyle: "none", borderColor: "currentcolor", boxShadow: "none" } as const;

const s = stylex.create({
  head: {
    paddingTop: space["--space-16"], paddingInline: space["--space-16"], paddingBottom: space["--space-16"],
    borderBottomWidth: "0.5px", borderBottomStyle: "solid", borderBottomColor: color["--border-tip"],
  },
  fields: { display: "flex", gap: space["--space-8"] },
  dateField: { flex: "1 1 0%", minWidth: 0 },
  timeField: { flex: "none", width: 76 },
  label: { display: "block", marginBottom: space["--space-8"], ...small, fontWeight: type["--weight-medium"], color: color["--text-tip-key"] },
  input: {
    width: "100%", boxSizing: "border-box", height: 32, paddingBlock: 6, paddingInline: space["--space-12"],
    borderRadius: radius["--radius-field"], borderWidth: "0.5px", borderStyle: "solid",
    borderColor: { default: color["--border-link-bar"], ":focus": color["--accent"] },
    backgroundColor: color["--bg-tip"], color: color["--text-1"], ...small, fontWeight: 400,
    outline: { default: "none", ":focus": `1px solid ${color["--accent"]}` },
    "::placeholder": { color: color["--text-tip-key"] },
  },
  kinds: { display: "flex", gap: space["--space-6"], marginTop: space["--space-16"] },
  kind: {
    height: 28, paddingBlock: 0, paddingInline: space["--space-6"], ...unbutton, borderRadius: radius["--radius-pill"],
    backgroundColor: { default: color["--bg-dp-layout"], ":hover": color["--bg-dp-layout-hover"] },
    color: { default: color["--text-tip-key"], ":hover": color["--text-tip"] },
    ...small, fontWeight: type["--weight-medium"],
  },
  kindOn: {
    backgroundColor: { default: color["--bg-dp-on"], ":hover": color["--bg-dp-on"] },
    color: { default: color["--text-dp-on"], ":hover": color["--text-dp-on"] },
  },
  body: { maxHeight: 300, overflow: "auto", paddingBlock: space["--space-12"], paddingInline: space["--space-16"] },
  calHead: {
    display: "flex", alignItems: "center", gap: space["--space-4"], height: 28, marginBottom: space["--space-8"],
    ...small, fontWeight: type["--weight-medium"], color: color["--text-tip"],
  },
  month: { flex: "1 1 0%" },
  step: {
    width: 24, height: 24, padding: 0, justifyContent: "center", ...unbutton, boxShadow: null, borderRadius: radius["--radius-pill"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-active"] }, backgroundPosition: "0 0",
    color: { default: color["--text-tip-key"], ":hover": color["--text-1"] },
  },
  cal: { display: "grid", gridTemplateColumns: "repeat(7, 1fr)" },
  week: { display: "grid", placeItems: "center", height: 32, ...small, fontWeight: type["--weight-medium"], color: color["--text-tip-key"] },
  weekendHead: {
    backgroundColor: color["--bg-dp-layout"],
    borderTopLeftRadius: radius["--radius-control"], borderTopRightRadius: radius["--radius-control"], borderBottomLeftRadius: 0, borderBottomRightRadius: 0,
  },
  day: {
    justifySelf: "stretch", height: 34, padding: 0, justifyContent: "center", ...unbutton, borderRadius: 0,
    backgroundColor: { default: "transparent", ":hover": color["--btn-hover"] }, color: color["--text-tip"], ...small, fontWeight: 400,
  },
  weekday: { backgroundPosition: "0 0" },
  weekend: { backgroundColor: { default: color["--bg-dp-layout"], ":hover": color["--bg-dp-layout"] } },
  dayOut: { color: color["--text-tip-key"] },
  dayMark: {
    display: "grid", placeItems: "center", width: 26, height: 26, borderRadius: radius["--radius-pill"],
    boxShadow: { default: null, [stylex.when.ancestor(":hover")]: `inset 0 0 0 1px ${color["--border-tip"]}` },
  },
  markOut: { opacity: 0.6 },
  markToday: { boxShadow: { default: `inset 0 0 0 1px ${color["--border-link-bar"]}`, [stylex.when.ancestor(":hover")]: `inset 0 0 0 1px ${color["--border-link-bar"]}` } },
  markOn: { backgroundColor: color["--accent"], color: color["--on-accent"] },
  year: { marginBottom: space["--space-12"] },
  yearName: { display: "block", marginBottom: space["--space-8"], ...small, fontWeight: type["--weight-medium"], color: color["--text-tip-key"] },
  grid: { display: "grid", gap: space["--space-6"] },
  cols2: { gridTemplateColumns: "repeat(2, 1fr)" },
  cols3: { gridTemplateColumns: "repeat(3, 1fr)" },
  cols4: { gridTemplateColumns: "repeat(4, 1fr)" },
  cell: {
    height: 24, padding: 0, justifyContent: "center", borderWidth: 0, borderStyle: "none", borderColor: "currentcolor", borderRadius: radius["--radius-pill"],
    backgroundColor: { default: color["--bg-dp-layout"], ":hover": color["--bg-dp-layout-hover"] },
    color: { default: color["--text-tip"], ":hover": color["--text-1"] },
    ...small, fontWeight: type["--weight-medium"], boxShadow: `0 0 0 0.5px ${color["--ring-dp"]}`,
  },
  cellOn: {
    backgroundColor: { default: color["--accent"], ":hover": color["--accent"] },
    color: { default: color["--on-accent"], ":hover": color["--on-accent"] },
  },
  clear: {
    display: "block", marginTop: space["--space-4"], marginRight: 0, marginBottom: 0, marginLeft: "auto", height: 24, paddingBlock: 0, paddingInline: space["--space-8"],
    ...unbutton, borderRadius: radius["--radius-pill"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-active"] }, backgroundPosition: "0 0",
    color: { default: color["--text-tip-key"], ":hover": color["--text-1"] }, ...small, fontWeight: type["--weight-medium"],
  },
});
