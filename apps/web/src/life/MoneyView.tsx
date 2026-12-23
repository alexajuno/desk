import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { Fragment, useEffect, useState } from "react";
import { LabelChip, type Hue } from "../ui/Chip";
import { media } from "../ui/media.stylex";
import { TextField } from "../ui/TextField";
import { color, radius, space, type } from "../ui/tokens.stylex";
import { cash, LINES, type Cash, type Line } from "./cash";
import { frame } from "./frame";
import { readBuy } from "./read";
import { Ring } from "./Ring";
import { life } from "./store";
import { pay, spend } from "./uses";
import { capital, money, named } from "./words";

const HUE: Record<Line, Hue> = { food: 4, shopping: 6, going_out: 1 };
const PAY = { room: "Room", savings: "Savings", everyday: "Everyday", subscriptions: "Subscriptions", tax: "Tax, insurance" };
const dayOf = (day: string, long?: boolean) => new Date(`${day.slice(0, 10)}T00:00`).toLocaleDateString("en-GB", long ? { weekday: "long" } : { weekday: "short", day: "numeric", month: "short" });

export const MoneyView = observer(function MoneyView() {
  useEffect(() => { void cash.load(); void life.load(); }, []);
  const d = cash.data;
  if (!d) return null;
  const spare = d.salary.whole - d.salary.parts.reduce((n, p) => n + p.amount, 0);
  return (
    <div {...stylex.props(frame.view)}>
      <div {...stylex.props(frame.main)}>
        <Month d={d} />
        <Payments d={d} />
      </div>
      <div {...stylex.props(frame.side)}>
        <Buy d={d} />
        <Lines d={d} />
        <section {...stylex.props(frame.card)}>
          <h2 {...stylex.props(frame.head)}>Where a month’s salary goes</h2>
          <Ring big={money(d.salary.whole)} small="a month" slices={[
            ...d.salary.parts.map((p) => ({ name: PAY[p.name], share: p.amount / d.salary.whole, amount: money(p.amount), arc: pay[p.name], fill: pay[p.name] })),
            { name: "Slack", share: spare / d.salary.whole, amount: money(spare) },
          ]} />
        </section>
        <section {...stylex.props(frame.card)}>
          <h2 {...stylex.props(frame.head)}>Accounts</h2>
          <div {...stylex.props(s.list)}>
            {d.accounts.map((a) => <span key={a.name} {...stylex.props(s.line)}>{a.name}<span {...stylex.props(frame.dim)}>{dayOf(a.at)}</span><span {...stylex.props(frame.amount)}>{money(a.amount)}</span></span>)}
          </div>
        </section>
      </div>
    </div>
  );
});

const Buy = observer(function Buy({ d }: { d: Cash }) {
  const [typed, setTyped] = useState("");
  const { what, price } = readBuy(typed);
  const v = price ? life.verdict(price) : null, { left, free, until } = d.week;
  return (
    <section {...stylex.props(frame.card, frame.first)}>
      <TextField aria-label="Can I buy it?" placeholder="Can I buy… a keyboard for 2.3M" value={typed} onChange={(e) => setTyped(e.target.value)} xstyle={s.field} />
      {v && price && life.data ? <>
        <h1 {...stylex.props(frame.title, s.answer)}>{life.short(v)}</h1>
        <p {...stylex.props(frame.why)}>{capital(what || "it")} costs {Math.round(price / d.wage)} hours of labour. {v.why}</p>
      </> : left !== null && <>
        <h1 {...stylex.props(frame.title, s.answer)}>{money(left)} left this week</h1>
        <p {...stylex.props(frame.why)}>{free ? `${money(free)} of it is free to spend until ${dayOf(until!, true)}.` : `Food needs all of it until ${dayOf(until!, true)}, so nothing else fits.`}</p>
      </>}
    </section>
  );
});

function Month({ d }: { d: Cash }) {
  const budget = LINES.reduce((n, l) => n + d.budget[l], 0), spent = d.spent.at(-1) ?? 0, today = d.spent.length;
  const top = Math.max(budget, spent) * 1.15, over = spent - budget;
  const x = (day: number) => (day / d.days) * 100, y = (v: number) => 100 - (v / top) * 100;
  const path = [`M0 ${y(0)}`, ...d.spent.map((v, i) => `L${x(i + 1)} ${y(v)}`)].join(" ");
  const pace = spent - (budget * today) / d.days;
  const marks = [1, 8, 15, 22, d.days];
  return (
    <section {...stylex.props(frame.card)}>
      <div {...stylex.props(s.top)}>
        <div>
          <div {...stylex.props(s.huge)}>{over > 0 ? `${money(over)} over` : `${money(-over)} left`}</div>
          <div {...stylex.props(s.of)}>{money(spent)} spent of {money(budget)}, {Math.round(spent / d.wage)} hours of labour</div>
        </div>
      </div>
      <div {...stylex.props(s.plot)}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" {...stylex.props(s.svg)}>
          <path d={`${path} L${x(today)} 100 L0 100 Z`} {...stylex.props(s.area)} />
          <path d={`M0 ${y(0)} L100 ${y(budget)}`} vectorEffect="non-scaling-stroke" {...stylex.props(s.pace)} />
          <path d={path} vectorEffect="non-scaling-stroke" {...stylex.props(s.spent)} />
        </svg>
        <span {...stylex.props(s.budget)} style={{ top: `${y(budget)}%` }}>{money(budget)}</span>
        <span {...stylex.props(s.point)} style={{ left: `${x(today)}%`, top: `${y(spent)}%` }} />
        <span {...stylex.props(s.flag, today > d.days * 0.75 && s.before)} style={{ left: `${x(today)}%`, top: `${y(spent)}%` }}>{money(Math.abs(pace))} {pace > 0 ? "above pace" : "below pace"}</span>
      </div>
      <div {...stylex.props(s.axis)}>{marks.map((m) => <span key={m} {...stylex.props(s.mark)} style={{ left: `${x(m)}%` }}>{m}</span>)}</div>
    </section>
  );
}

function Lines({ d }: { d: Cash }) {
  return (
    <section {...stylex.props(frame.card)}>
      <h2 {...stylex.props(frame.head)}>This month’s budgets</h2>
      <div {...stylex.props(s.list)}>
        {LINES.map((l) => (
          <div key={l} {...stylex.props(s.part)}>
            <span {...stylex.props(s.line)}>{named(l)}<span {...stylex.props(frame.amount)}>{d.lines[l] ? money(d.lines[l]) : "0"}<span {...stylex.props(s.cap)}> of {money(d.budget[l])}</span></span></span>
            <span {...stylex.props(frame.bar)}><span {...stylex.props(frame.barOn, spend[l])} style={{ width: `${Math.min(100, (d.lines[l] / d.budget[l]) * 100)}%` }} /></span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Payments({ d }: { d: Cash }) {
  const days = [...new Set(d.rows.map((r) => r.at.slice(0, 10)))];
  return (
    <section {...stylex.props(frame.card)}>
      {days.map((day) => (
        <Fragment key={day}>
          <h2 {...stylex.props(s.day)}>{dayOf(day)}</h2>
          {d.rows.filter((r) => r.at.startsWith(day)).map((r) => (
            <div key={`${r.at} ${r.amount}`} {...stylex.props(s.row)}>
              <span {...stylex.props(s.name)}>{r.name}{r.what && <span {...stylex.props(s.what)}>{r.what}</span>}</span>
              {r.line ? <LabelChip hue={HUE[r.line]}>{named(r.line)}</LabelChip> : <LabelChip hue={7}>What was it?</LabelChip>}
              <span {...stylex.props(s.paid)}>{money(r.amount)}</span>
            </div>
          ))}
        </Fragment>
      ))}
    </section>
  );
}

const s = stylex.create({
  field: { width: "100%", height: 40, boxSizing: "border-box", fontSize: type["--font-size-md"] },
  answer: { marginTop: space["--space-12"] },
  top: { display: "flex", justifyContent: "space-between" },
  huge: { fontFamily: type["--font-title"], fontSize: type["--font-size-2xl"], fontWeight: type["--weight-semibold"], lineHeight: 1.25, color: color["--text-1"] },
  of: { marginTop: space["--space-2"], fontSize: type["--font-size-md"], color: color["--text-3"] },
  plot: { position: "relative", height: 220, marginTop: space["--space-16"], borderBottomWidth: 1, borderBottomStyle: "solid", borderBottomColor: color["--border-2"] },
  svg: { position: "absolute", inset: 0, width: "100%", height: "100%" },
  area: { fill: color["--use-labour-soft"] },
  pace: { fill: "none", stroke: color["--text-4"], strokeWidth: 1.5, strokeDasharray: "4 5" },
  spent: { fill: "none", stroke: color["--use-labour"], strokeWidth: 2.5, strokeLinejoin: "round" },
  budget: { position: "absolute", right: 0, transform: "translateY(-120%)", fontSize: type["--font-size-xs"], color: color["--text-3"] },
  point: {
    position: "absolute", width: 12, height: 12, boxSizing: "border-box", transform: "translate(-50%, -50%)", borderWidth: 3, borderStyle: "solid", borderColor: color["--use-labour"],
    borderRadius: radius["--radius-pill"], backgroundColor: color["--bg-card"],
  },
  flag: {
    position: "absolute", transform: { default: "translate(12px, -50%)", [media.phone]: "translate(calc(-100% - 12px), -100%)" }, paddingBlock: space["--space-2"], paddingInline: space["--space-8"], borderRadius: radius["--radius-control"], backgroundColor: color["--text-1"],
    color: color["--bg-panel"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-medium"], lineHeight: "18px", whiteSpace: "nowrap",
  },
  before: { transform: "translate(calc(-100% - 12px), -130%)" },
  axis: { position: "relative", height: 16, marginTop: space["--space-6"] },
  mark: { position: "absolute", transform: "translateX(-100%)", fontSize: type["--font-size-xs"], lineHeight: "16px", color: color["--text-4"] },
  list: { display: "flex", flexDirection: "column", gap: space["--space-12"] },
  part: { display: "flex", flexDirection: "column", gap: space["--space-6"] },
  line: { display: "flex", alignItems: "baseline", gap: space["--space-8"], fontSize: type["--font-size-sm"], lineHeight: "16px", color: color["--text-2"] },
  cap: { color: color["--text-3"] },
  day: { marginBlock: { default: space["--space-12"], ":first-child": 0 }, marginBottom: space["--space-4"], marginInline: 0, fontSize: type["--font-size-xs"], fontWeight: type["--weight-medium"], lineHeight: "16px", color: color["--text-3"] },
  row: { display: "flex", alignItems: "center", gap: space["--space-12"], height: 36, fontSize: type["--font-size-md"], color: color["--text-1"] },
  name: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: type["--weight-medium"] },
  what: { marginLeft: space["--space-8"], fontWeight: type["--weight-regular"], color: color["--text-3"] },
  paid: { width: 56, textAlign: "right" },
});
