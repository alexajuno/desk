import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { BarButton, BarChart, Card, type ChartLine, LineChart, NavLabel, type Series, Swatch, Table, TableCell, TableHead, TableRow, Tally, useStore } from "luic";
import { media } from "luic/media.stylex";
import { color, space, type } from "luic/tokens.stylex";
import { filters, pick } from "./filter";
import { type Cash, findIn, type Line, visitMonth } from "./page";
import { Payment } from "./Payments";
import { use } from "./tokens.stylex";
import { Top } from "./Top";
import { fills, lineFills } from "./uses";
import { exact, LINES, money, months, said, short, weekday } from "./words";

const monthName = (month: string, long = false) => said(`${month}-01`, long ? { month: "long", year: "numeric" } : { month: "short" });

const lineSeries: Series[] = [...(["food", "shopping", "going_out"] as Line[]).map((line) => ({ key: line, name: LINES[line], fill: lineFills[line] })), { key: "unnamed", name: "Unnamed", fill: fills.other }];

export function Money({ d }: { d: Cash }) {
  return (
    <>
      <Spending d={d} />
      <div {...stylex.props(s.pair)}><Months d={d} /><Places d={d} /></div>
      <div {...stylex.props(s.pair)}><Latest d={d} /><Pay d={d} /></div>
    </>
  );
}

function Spending({ d }: { d: Cash }) {
  const { whole, week, wage } = d, spent = d.spent.at(-1) ?? 0, over = spent - whole;
  const days = Array.from({ length: d.days + 1 }, (_, i) => i), day = (i: number) => `${d.month}-${String(i).padStart(2, "0")}`;
  const lines: ChartLine[] = [
    ...(whole ? [{ key: "pace", name: "Pace", ink: s.pace, dashed: true, values: days.map((i) => (whole * i) / d.days) }] : []),
    { key: "spent", name: "Spent", ink: s.spent, area: true, values: [0, ...d.spent] },
  ];
  return (
    <Card>
      <Top big={!whole ? `${money(spent)} spent` : over > 0 ? `${money(over)} over` : `${money(-over)} left`} dim={whole ? `${money(spent)} / ${money(whole)}` : undefined}
        end={week && week.left !== null && <span title={week.free ? `${money(week.free)} of it is free, food needs the rest` : `Food needs all of it until ${weekday(week.until!, true)}`} {...stylex.props(s.week, week.left < 0 && s.over)}>{week.left < 0 ? `${money(-week.left)} over this week` : `${money(week.left)} left this week`}</span>} />
      <div {...stylex.props(s.split)}>
        <LineChart label="Spent this month" lines={lines} height={196} format={money} names={days.map((i) => (i ? short(day(i)) : monthName(d.month, true)))} ticks={[1, 8, 15, 22, d.days].map((i) => ({ at: i, label: String(i) }))} />
        <Budgets d={d} note={spent ? `${Math.round(spent / wage)}h` : ""} />
      </div>
    </Card>
  );
}

function Budgets({ d, note }: { d: Cash; note: string }) {
  const { values, not } = useStore(filters.money), on = (key: string) => values.includes(key) && !not;
  return (
    <div {...stylex.props(s.rows)}>
      {(Object.keys(d.budget) as Line[]).map((line) => (
        <Tally key={line} mark={<Swatch fill={lineFills[line]} />} name={LINES[line]} value={money(d.lines[line])} of={money(d.budget[line])} over={d.lines[line] > d.budget[line]} on={on(line)} title={on(line) ? "Show every budget" : `Show only ${LINES[line].toLowerCase()}`} onClick={() => pick(filters.money, line)} />
      ))}
      {d.unnamed > 0 && <Tally mark={<Swatch fill={fills.other} />} name="Unnamed" value={money(d.unnamed)} on={on("unnamed")} title="Show only payments with no name yet" onClick={() => pick(filters.money, "unnamed")} />}
      {note && <div {...stylex.props(s.note)}><Tally dim name="In hours of work" value={note} /></div>}
    </div>
  );
}

function Months({ d }: { d: Cash }) {
  const partial = d.since && d.months.some((m) => `${m.month}-01` < d.since!);
  return (
    <Card title={<Titled end={partial && <span title="Before that, only online orders are known">{`Complete since ${said(d.since!, { day: "numeric", month: "short" })}`}</span>}>By month</Titled>}>
      <BarChart wide label="Spent each month" series={lineSeries} height={168} format={money} picked={d.month} onPick={(month) => visitMonth(month)}
        bars={d.months.map((m) => ({ key: m.month, name: monthName(m.month, true), label: monthName(m.month), values: m.lines }))} />
    </Card>
  );
}

function Places({ d }: { d: Cash }) {
  if (!d.places.length) return <Card title="Most paid" />;
  return (
    <Card title="Most paid">
      <div {...stylex.props(s.list)}>
        {d.places.map((p) => <Tally key={`${p.name} ${p.line}`} mark={<Swatch fill={p.line ? lineFills[p.line] : fills.other} />} name={<>{p.name}{p.times > 1 && <span {...stylex.props(s.times)}>{p.times} times</span>}</>} value={money(p.total)} title={`Every payment to ${p.name}`} onClick={() => findIn({ words: p.name })} />)}
      </div>
    </Card>
  );
}

function Latest({ d }: { d: Cash }) {
  return (
    <Card title={<Titled end={d.count > d.latest.length && <BarButton onClick={() => findIn({ month: d.month })}>{`All ${d.count}`}</BarButton>}>Payments</Titled>}>
      <div {...stylex.props(s.payments)}>{d.latest.map((r) => <Payment key={r.id} r={r} date="shown" chip={false} />)}</div>
    </Card>
  );
}

function Pay({ d }: { d: Cash }) {
  const { whole, parts } = d.salary;
  return (
    <Card title={<Titled end={money(whole)}>Salary</Titled>}>
      <div {...stylex.props(s.list)}>
        {parts.map((p) => <Tally key={p.name} name={LINES[p.name]} value={money(p.amount)} />)}
        <Tally dim name="Slack" title="What no line of the plan takes" value={money(whole - parts.reduce((n, p) => n + p.amount, 0))} />
        {d.accounts.length > 0 && <NavLabel>Accounts</NavLabel>}
        {d.accounts.map((a) => <Tally key={a.name} name={a.name} value={exact(a.amount)} title={`As of ${short(a.at.slice(0, 10))}`} />)}
      </div>
    </Card>
  );
}

function Titled({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return <span {...stylex.props(s.titled)}>{children}{end && <span {...stylex.props(s.end)}>{end}</span>}</span>;
}

export function Runway({ d }: { d: Cash }) {
  const { months: held, ahead, lives } = d.runway, last = ahead.at(-1);
  const lines: ChartLine[] = [
    { key: "moves", name: "With every move", ink: s.moves, dashed: true, values: [held, ...ahead.map((m) => m.moves)] },
    { key: "plan", name: "The plan", ink: s.plan, area: true, values: [held, ...ahead.map((m) => m.plan)] },
  ];
  return (
    <Card>
      <Top big={months(held)} dim={last ? `${months(last.plan)} by ${monthName(last.month, true)}` : ""} />
      <LineChart label="Months of runway" lines={lines} format={(v) => String(v >= 10 ? Math.round(v) : Number(v.toFixed(1)))} names={["Now", ...ahead.map((m) => monthName(m.month, true))]}
        ticks={[{ at: 0, label: "Now" }, ...ahead.flatMap((m, i) => (i % 3 === 2 ? [{ at: i + 1, label: monthName(m.month) }] : []))]} />
      <Table label="Free in" xstyle={s.lives} head={<><TableHead>Free in</TableHead><TableHead xstyle={s.year}><Key ink={s.planFill}>The plan</Key></TableHead><TableHead xstyle={s.year}><Key ink={s.movesFill}>Every move</Key></TableHead></>}>
        {lives.map((x) => <TableRow key={x.name}><TableCell>{x.name[0].toUpperCase() + x.name.slice(1)}</TableCell><TableCell dim={!x.plan}>{x.plan ?? "–"}</TableCell><TableCell dim={!x.moves}>{x.moves ?? "–"}</TableCell></TableRow>)}
      </Table>
    </Card>
  );
}

function Key({ ink, children }: { ink: stylex.StyleXStyles; children: ReactNode }) {
  return <span {...stylex.props(s.key)}><Swatch fill={ink} />{children}</span>;
}

const s = stylex.create({
  pair: { display: "grid", gridTemplateColumns: { default: "minmax(0, 1fr) minmax(0, 1fr)", "@container (max-width: 820px)": "minmax(0, 1fr)" }, gap: space["--space-12"] },
  split: { display: "grid", gridTemplateColumns: { default: "minmax(0, 1fr) 264px", "@container (max-width: 820px)": "minmax(0, 1fr)" }, columnGap: space["--space-24"], rowGap: space["--space-16"], alignItems: "start" },
  rows: { display: "flex", flexDirection: "column", marginInline: { default: 0, [media.phone]: -8 } },
  list: { display: "flex", flexDirection: "column", marginInline: -8 },
  payments: { marginInline: -12 },
  note: { marginTop: space["--space-4"], paddingTop: space["--space-4"], borderTopWidth: 1, borderTopStyle: "solid", borderTopColor: color["--hairline"] },
  week: { fontSize: type["--font-size-sm"], color: color["--text-2"] },
  over: { color: color["--warning"] },
  times: { marginLeft: space["--space-8"], color: color["--text-4"] },
  titled: { display: "flex", alignItems: "center", minHeight: 16 },
  end: { marginLeft: "auto", marginBlock: -6, fontWeight: type["--weight-regular"], fontVariantNumeric: "tabular-nums", color: color["--text-4"] },
  pace: { color: color["--text-4"] },
  spent: { color: use["--use-labour"] },
  plan: { color: use["--use-investment"] },
  moves: { color: color["--text-3"] },
  planFill: { backgroundColor: use["--use-investment"] },
  movesFill: { backgroundColor: color["--text-3"] },
  lives: { marginTop: space["--space-16"] },
  year: { width: { default: 140, [media.phone]: 96 } },
  key: { display: "inline-flex", alignItems: "center", gap: space["--space-6"], verticalAlign: "bottom" },
});
