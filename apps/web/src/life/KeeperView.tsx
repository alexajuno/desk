import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, useState } from "react";
import { Button } from "../ui/Button";
import { media } from "../ui/media.stylex";
import { TextField } from "../ui/TextField";
import { color, motion, radius, space, type } from "../ui/tokens.stylex";
import { now, type Block, type Day, type Kind, type Now } from "./now";
import { readBuy } from "./read";
import { life } from "./store";
import { capital, money, time } from "./words";

const DAY = 1440;
const START = 6;
const HOURS = [6, 9, 12, 15, 18, 21, 24, 27];
const NAMES: Record<Kind, string> = { sleep: "Asleep", work: "Work", own: "Own projects", phone: "Phone" };
const SHOWN: Kind[] = ["sleep", "work", "own", "phone"];
const at = (minutes: number) => `${(minutes / DAY) * 100}%`;
const clock = (minutes: number) => { const m = minutes + START * 60; return `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, "0")}`; };

export const KeeperView = observer(function KeeperView() {
  useEffect(() => { void now.load(); void life.load(); }, []);
  const d = now.data;
  if (!d) return null;
  return (
    <div {...stylex.props(s.view)}>
      <Say d={d} />
      <Week d={d} />
      <AskToBuy wage={d.wage} />
    </div>
  );
});

const Say = observer(function Say({ d }: { d: Now }) {
  const { decision } = d, said = now.said;
  const title = !decision ? "Nothing to decide now" : said === "accept" ? decision.done : said === "refuse" ? "Staying up" : decision.title;
  const line = !decision ? d.next : said === "accept" ? decision.after : said === "refuse" ? "Noted. It counts in Sunday’s review." : decision.why;
  return (
    <div {...stylex.props(s.say)} key={said ?? "ask"}>
      <h1 {...stylex.props(s.title)}>{title}</h1>
      <p {...stylex.props(s.why)}>{line}</p>
      {decision && (
        <div {...stylex.props(s.buttons)}>
          {said ? <Button type="button" size="lg" onClick={() => now.answer(null)}>Undo</Button> : <>
            <Button type="button" size="lg" variant="primary" onClick={() => now.answer("accept")}>{decision.accept}</Button>
            <Button type="button" size="lg" variant="ghost" onClick={() => now.answer("refuse")}>{decision.refuse}</Button>
          </>}
        </div>
      )}
    </div>
  );
});

function Week({ d }: { d: Now }) {
  const late = d.week.reduce((n, day) => n + (day.bed ? Math.max(0, day.bed - d.line) : 0), 0);
  return (
    <section aria-label="Your last 7 days">
      <div {...stylex.props(s.week)}>
        {d.week.map((day) => <DayRow key={day.day} day={day} line={d.line} />)}
        <span {...stylex.props(s.lineBox)}><span {...stylex.props(s.line)} style={{ left: at(d.line) }} /></span>
        <span />
        <div {...stylex.props(s.axis)}>
          {HOURS.map((h) => <span key={h} {...stylex.props(s.hour)} style={{ left: at((h - START) * 60) }}>{h % 24}</span>)}
          <span {...stylex.props(s.hour, s.bedtime)} style={{ left: at(d.line) }}>23</span>
        </div>
      </div>
      <div {...stylex.props(s.legend)}>
        {SHOWN.map((k) => (
          <span key={k} {...stylex.props(s.part)}><span {...stylex.props(s.mark, tone[k])} />{NAMES[k]} <span {...stylex.props(s.sum)}>{d.total[k]} h</span>{d.goal[k] && ` of ${d.goal[k]}`}</span>
        ))}
        {late > 0 && <span {...stylex.props(s.part)}><span {...stylex.props(s.mark, tone.late)} />After 23:00 <span {...stylex.props(s.sum)}>{time(late)}</span></span>}
      </div>
    </section>
  );
}

function split(b: Block, line: number): (Block & { late?: boolean })[] {
  if (b.kind === "sleep" || b.to <= line) return [b];
  return b.from >= line ? [{ ...b, late: true }] : [{ ...b, to: line }, { ...b, from: line, late: true }];
}

function DayRow({ day, line }: { day: Day; line: number }) {
  const name = new Date(`${day.day}T00:00`).toLocaleDateString("en-GB", { weekday: "short" });
  return (
    <>
      <span {...stylex.props(s.name)}>{name}</span>
      <div {...stylex.props(s.track)}>
        {day.blocks.flatMap((b) => split(b, line)).map((b) => (
          <span key={`${b.from} ${b.kind}`} {...stylex.props(s.block, tone[b.late && day.bed && b.to <= day.bed + 10 ? "late" : b.kind])} style={{ left: at(b.from), width: at(b.to - b.from) }}
            title={`${NAMES[b.kind]}, ${clock(b.from)} to ${clock(b.to)}`}>
            {b.kind === "sleep" && b.from > line - 120 && day.slept && <span {...stylex.props(s.slept)}>{time(day.slept)}</span>}
          </span>
        ))}
      </div>
    </>
  );
}

const AskToBuy = observer(function AskToBuy({ wage }: { wage: number }) {
  const [typed, setTyped] = useState("");
  const { what, price } = readBuy(typed);
  const v = price ? life.verdict(price) : null;
  return (
    <div {...stylex.props(s.ask)}>
      <TextField aria-label="Can I buy it?" placeholder="Can I buy… a keyboard for 2.3M" value={typed} onChange={(e) => setTyped(e.target.value)} xstyle={s.field} />
      {v && price && life.data && (
        <div {...stylex.props(s.verdict)}>
          <span {...stylex.props(s.short)}>{life.short(v)}</span>
          <span>{capital(what || "it")} costs {Math.round(price / wage)} hours of work, at {money(wage)} an hour. {v.why}</span>
        </div>
      )}
    </div>
  );
});

const enter = stylex.keyframes({ from: { opacity: 0, transform: "translateY(4px)" }, to: { opacity: 1, transform: "none" } });

const tone = stylex.create({
  sleep: { backgroundColor: color["--bg-active"] },
  work: { backgroundColor: color["--text-2"] },
  own: { backgroundColor: color["--text-3"] },
  phone: { backgroundColor: color["--text-5"] },
  late: { backgroundColor: color["--accent"] },
});

const s = stylex.create({
  view: {
    display: "flex", flexDirection: "column", gap: { default: 48, [media.phone]: 32 }, boxSizing: "border-box", width: 920, maxWidth: { default: "calc(100% - 64px)", [media.phone]: "calc(100% - 32px)" },
    marginInline: "auto", paddingTop: { default: 72, [media.phone]: 24 }, paddingBottom: 64, fontFamily: type["--font"], fontVariantNumeric: "tabular-nums",
  },
  say: { animationName: enter, animationDuration: motion["--duration-move"], animationTimingFunction: motion["--ease-glide"] },
  title: { margin: 0, fontFamily: type["--font-title"], fontSize: type["--font-size-2xl"], fontWeight: type["--weight-semibold"], lineHeight: 1.3, color: color["--text-1"] },
  why: { maxWidth: 620, marginBlock: space["--space-8"], marginInline: 0, fontSize: type["--font-size-lg"], fontWeight: type["--weight-regular"], lineHeight: 1.55, color: color["--text-2"] },
  buttons: { display: "flex", gap: space["--space-8"], marginTop: space["--space-16"] },
  week: { position: "relative", display: "grid", gridTemplateColumns: "36px minmax(0, 1fr)", alignItems: "center", rowGap: space["--space-6"] },
  name: { fontSize: type["--font-size-xs"], color: color["--text-3"] },
  track: { position: "relative", height: { default: 28, [media.phone]: 24 }, borderRadius: radius["--radius-control"], overflow: "hidden", backgroundColor: color["--bg-raised"] },
  block: { position: "absolute", top: 0, bottom: 0, display: "flex", alignItems: "center", overflow: "hidden" },
  slept: { paddingLeft: space["--space-8"], fontSize: type["--font-size-xs"], color: color["--text-2"], whiteSpace: "nowrap" },
  lineBox: { position: "absolute", top: 0, bottom: 20, left: 36, right: 0, pointerEvents: "none" },
  line: { position: "absolute", top: -4, bottom: 0, width: 1, backgroundColor: color["--accent"] },
  axis: { position: "relative", height: 14 },
  hour: { position: "absolute", transform: "translateX(-50%)", fontSize: type["--font-size-xs"], lineHeight: "14px", color: color["--text-4"] },
  bedtime: { color: color["--accent-text"] },
  legend: { display: "flex", flexWrap: "wrap", columnGap: space["--space-24"], rowGap: space["--space-6"], marginTop: space["--space-16"], paddingLeft: { default: 36, [media.phone]: 0 }, fontSize: type["--font-size-sm"], color: color["--text-3"] },
  part: { display: "inline-flex", alignItems: "center", gap: space["--space-6"], whiteSpace: "nowrap" },
  mark: { width: 10, height: 10, borderRadius: radius["--radius-mark"] },
  sum: { color: color["--text-1"] },
  ask: { display: "flex", flexDirection: "column", gap: space["--space-12"], paddingLeft: { default: 36, [media.phone]: 0 } },
  field: { height: 40, fontSize: type["--font-size-md"] },
  verdict: { display: "flex", flexDirection: "column", gap: space["--space-4"], fontSize: type["--font-size-md"], lineHeight: 1.5, color: color["--text-2"] },
  short: { fontSize: type["--font-size-lg"], fontWeight: type["--weight-semibold"], color: color["--text-1"] },
});
