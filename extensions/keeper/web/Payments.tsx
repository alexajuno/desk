import * as stylex from "@stylexjs/stylex";
import { memo, useEffect, useRef, useState } from "react";
import { BareButton, Button, createStore, GLYPH, GroupHead, type Hue, IconButton, LabelChip, Swatch, useStore } from "luic";
import { media } from "luic/media.stylex";
import { color, radius, space, type } from "luic/tokens.stylex";
import { clear, filters } from "./filter";
import { askFor, asking, type Line, look, type Paid, type Payments as Listed, payments, place, SHOWN } from "./page";
import { tellAbout } from "./chat";
import { fills, lineFills } from "./uses";
import { dayOf, exact, LINES, monthOf, period, plus, said, short } from "./words";

const HUES: Record<Line, Hue> = { food: 4, shopping: 6, going_out: 1 };
const AHEAD = "800px";

export const finding = createStore(asking.get().words !== "");
asking.subscribe(() => { if (asking.get().words && !finding.get()) finding.set(true); });

export function find() {
  if (place.get().view !== "payments") look("payments");
  finding.set(true);
  requestAnimationFrame(() => document.querySelector<HTMLInputElement>("[data-find]")?.focus());
}

export function Find() {
  const { words } = useStore(asking), shut = () => { finding.set(false); if (words) askFor({ words: "" }); };
  return (
    <label {...stylex.props(s.find)}>
      {GLYPH.search}
      <input autoFocus={!words} data-find="" placeholder="Find a payment…" aria-label="Find a payment" value={words} onChange={(e) => askFor({ words: e.target.value })} onBlur={() => { if (!asking.get().words) finding.set(false); }}
        onKeyDown={(e) => { if (e.key === "Escape") shut(); }} {...stylex.props(s.typed)} />
      {words && <IconButton round size="sm" label="Clear" title="Clear  Esc" icon={GLYPH.close} onClick={shut} />}
    </label>
  );
}

export function Sum() {
  const found = useStore(payments);
  return found && <span title={`${found.count} payment${found.count === 1 ? "" : "s"}`} {...stylex.props(s.sum)}>{exact(found.total)}</span>;
}

function weekOf(key: string, month: string | null) {
  const from = month && key < `${month}-01` ? `${month}-01` : key, last = plus(key, 6), end = month && plus(`${monthOf(month, 1)}-01`, -1);
  return period("week", from, end && last > end ? end : last) + (month || key.slice(0, 4) === String(new Date().getFullYear()) ? "" : ` ${key.slice(0, 4)}`);
}

function named(day: string) {
  const today = dayOf(new Date());
  return day === today ? "Today" : day === plus(today, -1) ? "Yesterday" : short(day);
}

export function Payments() {
  const found = useStore(payments), { words, month: asked } = useStore(asking), narrow = useStore(filters.money).values.length > 0, [shut, setShut] = useState<string[]>([]);
  if (!found) return null;
  const fold = (key: string) => setShut((was) => (was.includes(key) ? was.filter((k) => k !== key) : [...was, key]));
  const { by, month, groups } = found, wide = () => { clear(filters.money); askFor({ words: "", month: null }); };
  return (
    <section aria-label="Payments">
      {!found.count && <p {...stylex.props(s.none)}>No payments{(narrow || words || asked) && <Button size="sm" onClick={wide}>Show all</Button>}</p>}
      {groups.map((g) => <Group key={g.key} g={g} by={by} month={month} dated={found.order === "largest" || by === "line"} folded={shut.includes(g.key)} fold={fold} />)}
      {found.more && <More shown={groups.reduce((n, g) => n + g.rows.length, 0)} />}
    </section>
  );
}

type GroupProps = { g: Listed["groups"][number]; by: string; month: string | null; dated: boolean; folded: boolean; fold: (key: string) => void };
const sameRows = (a: Paid[], b: Paid[]) => a.length === b.length && a.every((r, i) => r.id === b[i].id && r.at === b[i].at && r.name === b[i].name && r.line === b[i].line && r.amount === b[i].amount);
const same = (a: GroupProps, b: GroupProps) => a.folded === b.folded && a.by === b.by && a.month === b.month && a.dated === b.dated && a.g.count === b.g.count && a.g.total === b.g.total && sameRows(a.g.rows, b.g.rows);

const Group = memo(function Group({ g: { key, count, total, rows }, by, month, dated, folded, fold }: GroupProps) {
  if (by === "day") return (
    <div {...stylex.props(s.day)}>
      <h2 {...stylex.props(s.dayHead)}>{named(key)}{count > 1 && <span {...stylex.props(s.dayTotal)}><Amount amount={total} /></span>}</h2>
      {rows.map((r) => <Payment key={r.id} r={r} chip />)}
    </div>
  );
  return (
    <div>
      {by !== "none" && (
        <div {...stylex.props(s.group)}>
          <GroupHead folded={folded} toggle={() => fold(key)} icon={by === "line" && <Swatch fill={lineFills[key as Line] ?? fills.other} />}
            label={by === "line" ? LINES[key] ?? "Unnamed" : weekOf(key, month)} count={count} end={exact(total)} />
        </div>
      )}
      {!folded && rows.map((r, i) => <Payment key={r.id} r={r} date={dated || r.at.slice(0, 10) !== rows[i - 1]?.at.slice(0, 10) ? "shown" : "same"} chip={by !== "line"} />)}
    </div>
  );
}, same);

function Amount({ amount }: { amount: number }) {
  const text = amount.toLocaleString("en-US"), end = text.endsWith(",000") ? text.length - 4 : text.length;
  return <>{text.slice(0, end)}<span {...stylex.props(s.round)}>{text.slice(end)}</span></>;
}

export function Payment({ r, date, chip }: { r: Paid; date?: "shown" | "same"; chip: boolean }) {
  const day = r.at.slice(0, 10), hour = r.at.slice(11), now = `${r.name} ${r.line} ${r.amount} ${r.at}`, first = useRef(now), [round, setRound] = useState(0);
  useEffect(() => { if (first.current !== now) { first.current = now; setRound((n) => n + 1); } }, [now]);
  return (
    <BareButton key={round} title="Tell the agent about it" onClick={() => tellAbout({ id: r.id, label: `${exact(r.amount)} on ${short(day)} ${hour}, ${r.name}`, ask: r.line ? "What should change?" : "What was it?" })} xstyle={[s.row, round > 0 && s.changed]}>
      {date && <span {...stylex.props(s.when)}>{date === "shown" && said(day, { weekday: "short", day: "numeric", month: "short" })}</span>}
      <span {...stylex.props(s.hour, date && s.spare)}>{hour}</span>
      <span data-tip-cut="" {...stylex.props(s.name)}>{r.name}{r.what && <span {...stylex.props(s.what)}>{r.what}</span>}</span>
      {(chip || !r.line) && <LabelChip hue={r.line ? HUES[r.line] : 7}>{r.line ? LINES[r.line] : "Unnamed"}</LabelChip>}
      <span {...stylex.props(s.amount)}><Amount amount={r.amount} /></span>
    </BareButton>
  );
}

function More({ shown }: { shown: number }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const near = (seen: IntersectionObserverEntry[]) => { if (seen.some((at) => at.isIntersecting) && asking.get().show < shown + SHOWN) askFor({ show: shown + SHOWN }); };
    const watched = new IntersectionObserver(near, { root: end.current!.closest("[data-ui=scroll]"), rootMargin: AHEAD });
    watched.observe(end.current!);
    return () => watched.disconnect();
  }, [shown]);
  return <div ref={end} {...stylex.props(s.end)} />;
}

const glows = stylex.keyframes({ from: { backgroundColor: color["--bg-selected"] } });

const s = stylex.create({
  changed: { animationName: glows, animationDuration: "1.6s", animationTimingFunction: "ease-out" },
  find: { display: "flex", alignItems: "center", gap: space["--space-8"], flex: 1, minWidth: 0, color: color["--text-3"], cursor: "text" },
  typed: { flex: 1, minWidth: 0, height: 28, padding: 0, borderWidth: 0, outlineStyle: "none", backgroundColor: "transparent", fontFamily: "inherit", fontSize: type["--font-size-sm"], color: color["--text-1"], "::placeholder": { color: color["--text-4"] } },
  sum: { marginRight: space["--space-4"], fontSize: type["--font-size-sm"], fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", color: color["--text-1"] },
  day: { paddingBlock: space["--space-4"], borderBottomWidth: { default: 1, ":last-of-type": 0 }, borderBottomStyle: "solid", borderBottomColor: color["--hairline"] },
  dayHead: { position: "sticky", top: 0, zIndex: 2, display: "flex", alignItems: "center", height: 28, margin: 0, paddingInline: space["--space-12"], backgroundColor: color["--bg-panel"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-medium"], fontVariantNumeric: "tabular-nums", color: color["--text-3"] },
  dayTotal: { marginLeft: "auto" },
  group: { position: "sticky", top: 0, zIndex: 2, paddingBottom: space["--space-2"], backgroundColor: color["--bg-panel"] },
  row: {
    display: "flex", alignItems: "center", gap: space["--space-12"], boxSizing: "border-box", width: "100%", height: 36, paddingInline: space["--space-12"], borderRadius: radius["--radius-control"], backgroundColor: { default: "transparent", ":hover": color["--row-hover"] }, contentVisibility: "auto", containIntrinsicSize: "auto 36px",
    fontSize: type["--font-size-sm"], fontWeight: type["--weight-regular"], fontVariantNumeric: "tabular-nums", textAlign: "left", color: color["--text-1"],
  },
  when: { flex: "none", width: 76, color: color["--text-3"], whiteSpace: "nowrap" },
  hour: { flex: "none", width: 38, color: color["--text-4"] },
  spare: { display: { default: "inline", [media.phone]: "none" } },
  name: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  what: { marginLeft: space["--space-8"], color: color["--text-3"] },
  amount: { flex: "none", minWidth: 80, textAlign: "right" },
  round: { color: color["--text-4"] },
  none: { display: "flex", flexDirection: "column", alignItems: "center", gap: space["--space-12"], marginBlock: 48, fontSize: type["--font-size-sm"], color: color["--text-3"] },
  end: { height: 1 },
});
