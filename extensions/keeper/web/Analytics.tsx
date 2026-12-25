import * as stylex from "@stylexjs/stylex";
import { Fragment, type ReactNode, useState } from "react";
import { BarChart, Card, GLYPH, type Series, Swatch, Tally } from "luic";
import { media } from "luic/media.stylex";
import { color, space, type as font } from "luic/tokens.stylex";
import { go, PHONE, type Report, type Span, type Use, USES } from "./page";
import { Top } from "./Top";
import { fills } from "./uses";
import { useMedia } from "./view";
import { dateOf, hours, lasting, NAMES, oclock, said, short, weekday } from "./words";

const AWAKE = USES.filter((u) => u !== "sleep"), HOUR = 60, APPS = 8, ROW = 28, PART = 24, AXIS = 32;
const seriesOf = (use: Use): Series => ({ key: use, name: NAMES[use], fill: fills[use] });
const stepOf = (most: number) => [15, 30, HOUR, 2 * HOUR, 5 * HOUR].find((n) => most / n <= 4) ?? 5 * HOUR;
const ticked = (day: string, span: Span, tight = false) => (span === "week" ? tight ? weekday(day) : `${weekday(day)} ${dateOf(day).getDate()}` : dateOf(day).getDate() % 7 === 1 ? dateOf(day).getDate() : "");
const shifted = (now: number, was: number) => (Math.abs(now - was) < 5 ? "same" : `${now > was ? "+" : "−"}${hours(Math.abs(now - was))}`);
const cased = (name: string) => name[0].toUpperCase() + name.slice(1);

export function Analytics({ r }: { r: Report }) {
  return (
    <>
      <Where r={r} />
      {r.focus && <div {...stylex.props(s.pair)}><Best f={r.focus} /><Depth f={r.focus} span={r.span} /></div>}
      {r.focus && <div {...stylex.props(s.pair)}><Pulls f={r.focus} /><Apps r={r} /></div>}
    </>
  );
}

function Where({ r }: { r: Report }) {
  const [only, setOnly] = useState<Use | null>(null), tight = useMedia(PHONE), drawn = only ? [only] : AWAKE, work = r.uses.find((u) => u.use === "labour")!;
  const most = Math.max(...r.days.map((d) => drawn.reduce((n, u) => n + d.total[u], 0))), rows = r.uses.filter((u) => u.minutes || u.of).map((u) => ({ ...u, parts: u.parts.filter((p) => p.minutes || p.of) }));
  const height = Math.max(200, rows.reduce((n, u) => n + ROW + u.parts.length * PART, 0) - AXIS);
  return (
    <Card>
      <Top big={`${hours(work.minutes)} worked`} dim={work.of ? `${hours(work.of)} planned` : ""} end={<span {...stylex.props(s.notes)}>
        {r.since && <span title="The laptop has no hours before that day">Laptop since {said(r.since, { day: "numeric", month: "short" })}</span>}
        {r.phone && <span title="Its hours since then are missing here. Send now in the usagehook app on it brings them." {...stylex.props(s.behind)}>{GLYPH.clock}Phone last read {short(r.phone.slice(0, 10))}, {r.phone.slice(11).replace(/^0/, "")}</span>}
      </span>} />
      <div {...stylex.props(s.split)}>
        <BarChart wide label="Hours each day" series={drawn.map(seriesOf)} height={height} step={stepOf(most)} format={hours} onPick={(day) => go("day", day)}
          bars={r.days.map((d) => ({ key: d.day, name: short(d.day), label: ticked(d.day, r.span, tight), values: d.total }))} />
        <div {...stylex.props(s.uses)}>
          {rows.map((u) => (
            <Fragment key={u.use}>
              <Tally mark={<Swatch fill={fills[u.use]} />} name={<>{NAMES[u.use]}{u.was !== null && <span title={`Against the ${r.span} before, up to the same moment`} {...stylex.props(s.aside)}>{shifted(u.minutes, u.was)}</span>}</>} value={hours(u.minutes)} of={u.of ? hours(u.of) : undefined}
                over={u.of !== null && u.minutes > u.of && (u.use === "leisure" || u.use === "labour")} on={only === u.use} title={only === u.use ? "Show every use" : `Show only ${NAMES[u.use].toLowerCase()}`} onClick={() => setOnly(only === u.use ? null : u.use)} />
              {u.parts.map((p) => <Tally key={p.name} under dim name={p.name ? cased(p.name) : "The rest"} value={hours(p.minutes)} of={p.of ? hours(p.of) : undefined} />)}
            </Fragment>
          ))}
        </div>
      </div>
    </Card>
  );
}

type Focus = NonNullable<Report["focus"]>;
const WHAT = "25 minutes or more on work or investment, with nothing else for over 2 minutes";

function Best({ f }: { f: Focus }) {
  const { best, clock } = f, order = clock.map((c) => c.hour), inside = (hour: number) => !!best && order.indexOf(hour) >= order.indexOf(best.from) && order.indexOf(hour) <= order.indexOf((best.to + 23) % 24);
  return (
    <Card title="Best hours">
      <Top big={best ? `${oclock(best.from)} to ${oclock(best.to)}` : "None yet"} dim={best ? `${best.share}% of your focus` : ""} title={WHAT} />
      <BarChart wide label="Focus by hour of the day" series={[{ key: "best", name: "Focus", fill: fills.labour }, { key: "rest", name: "Focus", fill: fills.rest }]} height={224} step={20} format={hours}
        bars={clock.map(({ hour, minutes }) => ({ key: String(hour), name: `${oclock(hour)} to ${oclock((hour + 1) % 24)}`, label: hour % 3 ? "" : hour, values: { [inside(hour) ? "best" : "rest"]: minutes } }))} />
    </Card>
  );
}

function Depth({ f, span }: { f: Focus; span: Span }) {
  const most = Math.max(...f.days.map((d) => d.minutes));
  return (
    <Card title="Focus">
      <Top big={hours(f.minutes)} dim={[`${f.count} ${f.count === 1 ? "stretch" : "stretches"}`, f.was !== null && `${shifted(f.minutes, f.was)} on the ${span} before`].filter(Boolean).join(", ")} title={WHAT} />
      <BarChart wide label="Focus each day" series={[{ key: "focus", name: "Focus", fill: fills.labour }]} height={140} step={stepOf(most)} format={hours} onPick={(day) => go("day", day)}
        bars={f.days.map((d) => ({ key: d.day, name: short(d.day), label: ticked(d.day, span, true), values: { focus: d.minutes } }))} />
      <div {...stylex.props(s.rows)}>
        <Tally name="Usual stretch" value={lasting(f.usual) || "0"} />
        {f.longest && <Tally name="Longest" title={`${said(f.longest.at.slice(0, 10), { weekday: "long", day: "numeric", month: "long" })}, ${f.longest.at.slice(11).replace(/^0/, "")}`} value={lasting(f.longest.minutes)} />}
        <Tally name="Breaks" title="Away from both screens between two stretches, up to 2 hours" value={f.breaks.count ? `${f.breaks.count}, ${hours(f.breaks.usual)} each` : "0"} />
      </div>
    </Card>
  );
}

function Listed({ title, tip, children }: { title: string; tip?: string; children: ReactNode }) {
  return <Card title={<span title={tip}>{title}</span>}><div {...stylex.props(s.list)}>{children}</div></Card>;
}

function Pulls({ f }: { f: Focus }) {
  return (
    <Listed title="What breaks focus" tip="What you opened when a stretch ended, and came back from within 2 hours">
      {f.pulls.length ? f.pulls.map((p) => <Tally key={`${p.name} ${p.use}`} mark={<Swatch fill={fills[p.use]} />} name={<>{p.name}<span {...stylex.props(s.aside)}>{p.times === 1 ? "once" : `${p.times} times`}</span></>} value={hours(p.minutes)} />) : <Tally dim name="Nothing" value="" />}
    </Listed>
  );
}

function Apps({ r }: { r: Report }) {
  return (
    <Listed title="Most used">
      {r.apps.slice(0, APPS).map((a) => <Tally key={`${a.name} ${a.use} ${a.device}`} mark={<Swatch fill={fills[a.use]} />} name={<>{a.name}{a.device === "phone" && <span {...stylex.props(s.aside)}>Phone</span>}</>} value={hours(a.minutes)} />)}
    </Listed>
  );
}

const s = stylex.create({
  pair: { display: "grid", gridTemplateColumns: { default: "minmax(0, 1fr) minmax(0, 1fr)", "@container (max-width: 820px)": "minmax(0, 1fr)" }, gap: space["--space-12"] },
  notes: { display: "inline-flex", flexWrap: "wrap", justifyContent: "flex-end", columnGap: space["--space-16"], fontSize: font["--font-size-xs"], color: color["--text-3"], whiteSpace: "nowrap" },
  behind: { display: "inline-flex", alignItems: "center", gap: space["--space-6"], color: color["--warning"] },
  split: { display: "grid", gridTemplateColumns: { default: "minmax(0, 1fr) 280px", "@container (max-width: 820px)": "minmax(0, 1fr)" }, columnGap: space["--space-24"], rowGap: space["--space-16"], alignItems: "start" },
  uses: { display: "flex", flexDirection: "column", marginInline: { default: 0, [media.phone]: -8 } },
  aside: { marginLeft: space["--space-8"], color: color["--text-4"] },
  rows: { display: "flex", flexDirection: "column", marginTop: space["--space-12"], marginInline: -8 },
  list: { display: "flex", flexDirection: "column", marginInline: -8 },
});
