import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, useState } from "react";
import { Button } from "../ui/Button";
import { TextField } from "../ui/TextField";
import { color, motion, radius, space, type } from "../ui/tokens.stylex";
import { DayCalendar } from "./DayCalendar";
import { NAMES, now, USES, type Now, type Shown, type Use } from "./now";
import { readBuy } from "./read";
import { life } from "./store";
import { arc, fill } from "./uses";
import { WeekChart } from "./WeekChart";
import { capital, money, time } from "./words";

export const KeeperView = observer(function KeeperView() {
  useEffect(() => { void now.load(); void life.load(); }, []);
  const d = now.data, shown = now.shown;
  if (!d || !shown || !now.day) return null;
  return (
    <div {...stylex.props(s.view)}>
      <div {...stylex.props(s.main)}>{now.span === "day" ? <DayCalendar day={now.day} /> : <WeekChart days={d.days} />}</div>
      <div {...stylex.props(s.side)}>
        <Say d={d} />
        <Shares shown={shown} />
        <Budget shown={shown} />
        <Apps shown={shown} />
        <AskToBuy wage={d.wage} />
      </div>
    </div>
  );
});

const Say = observer(function Say({ d }: { d: Now }) {
  const { decision } = d, said = now.said;
  const title = !decision ? "Nothing to decide now" : said === "accept" ? decision.done : said === "refuse" ? "Staying up" : decision.title;
  const line = !decision ? d.next : said === "accept" ? decision.after : said === "refuse" ? "Noted. It counts in Sunday’s review." : decision.why;
  return (
    <section {...stylex.props(s.card, s.first)}>
      <div {...stylex.props(s.say)} key={said ?? "ask"}>
        <h1 {...stylex.props(s.title)}>{title}</h1>
        <p {...stylex.props(s.why)}>{line}</p>
        {decision && (
          <div {...stylex.props(s.buttons)}>
            {said ? <Button type="button" onClick={() => now.answer(null)}>Undo</Button> : <>
              <Button type="button" variant="primary" onClick={() => now.answer("accept")}>{decision.accept}</Button>
              <Button type="button" onClick={() => now.answer("refuse")}>{decision.refuse}</Button>
            </>}
          </div>
        )}
      </div>
    </section>
  );
});

const R = 42;
const AROUND = 2 * Math.PI * R;

function Shares({ shown }: { shown: Shown }) {
  const whole = shown.days * 1440;
  const awake = USES.reduce((n, use) => n + (use === "sleep" ? 0 : shown.total[use]), 0);
  let from = 0;
  return (
    <section {...stylex.props(s.card, s.shares)}>
      <span {...stylex.props(s.ring)}>
        <svg viewBox="0 0 100 100" aria-hidden="true" {...stylex.props(s.svg)}>
          <circle cx="50" cy="50" r={R} {...stylex.props(s.track)} />
          {USES.map((use) => {
            const long = (shown.total[use] / whole) * AROUND, start = from;
            from += long;
            return long > 2 && <circle key={use} cx="50" cy="50" r={R} strokeDasharray={`${long - 1.5} ${AROUND}`} strokeDashoffset={-start} {...stylex.props(s.arc, arc[use])} />;
          })}
        </svg>
        <span {...stylex.props(s.centre)}><span {...stylex.props(s.big)}>{time(shown.days > 1 ? Math.round(awake / 60) * 60 : awake)}</span><span {...stylex.props(s.dim)}>on screens</span></span>
      </span>
      <div {...stylex.props(s.legend)}>
        {USES.map((use) => (
          <span key={use} {...stylex.props(s.entry)}><span {...stylex.props(s.dot, fill[use])} />{NAMES[use]}<span {...stylex.props(s.amount)}>{time(shown.total[use])}</span></span>
        ))}
      </div>
    </section>
  );
}

const Budget = observer(function Budget({ shown }: { shown: Shown }) {
  const rows = (["labour", "investment", "sleep"] as Use[]).map((use) => ({ use, of: now.budget(use) }));
  return (
    <section {...stylex.props(s.card, s.budget)}>
      {rows.map(({ use, of }) => (
        <div key={use} {...stylex.props(s.tile)}>
          <span {...stylex.props(s.dim)}>{NAMES[use]}</span>
          <span {...stylex.props(s.big)}>{of ? `${Math.round((shown.total[use] / of) * 100)}%` : "Off"}</span>
          <span {...stylex.props(s.dim)}>{of ? `of ${time(of)}` : "weekend"}</span>
        </div>
      ))}
    </section>
  );
});

function Apps({ shown }: { shown: Shown }) {
  const top = shown.apps.slice(0, 7), most = top[0]?.minutes ?? 1;
  return (
    <section {...stylex.props(s.card)}>
      <h2 {...stylex.props(s.head)}>Apps and sites</h2>
      <div {...stylex.props(s.apps)}>
        {top.map((a) => (
          <span key={`${a.name} ${a.kind} ${a.device}`} {...stylex.props(s.app)} title={`${NAMES[a.kind]}, on the ${a.device}`}>
            <span {...stylex.props(s.appName)}>{a.name}</span>
            <span {...stylex.props(s.bar)}><span {...stylex.props(s.barOn, fill[a.kind])} style={{ width: `${(a.minutes / most) * 100}%` }} /></span>
            <span {...stylex.props(s.amount)}>{time(a.minutes)}</span>
          </span>
        ))}
      </div>
    </section>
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
          <span {...stylex.props(s.title)}>{life.short(v)}</span>
          <span>{capital(what || "it")} costs {Math.round(price / wage)} hours of labour, at {money(wage)} an hour. {v.why}</span>
        </div>
      )}
    </div>
  );
});

const enter = stylex.keyframes({ from: { opacity: 0, transform: "translateY(4px)" }, to: { opacity: 1, transform: "none" } });
const narrow = "@container (max-width: 899px)";

const s = stylex.create({
  view: {
    display: "grid", gridTemplateColumns: { default: "minmax(0, 1fr) 360px", [narrow]: "minmax(0, 1fr)" }, gap: space["--space-12"], boxSizing: "border-box", minHeight: "100%",
    maxWidth: 1360, marginInline: "auto", padding: space["--space-12"], paddingBottom: { default: space["--space-12"], [narrow]: 96 }, fontFamily: type["--font"], fontVariantNumeric: "tabular-nums",
  },
  main: { display: "grid", minWidth: 0, order: { default: 0, [narrow]: 1 } },
  side: { display: { default: "flex", [narrow]: "contents" }, flexDirection: "column", gap: space["--space-12"], minWidth: 0 },
  card: { boxSizing: "border-box", padding: space["--space-16"], borderWidth: 1, borderStyle: "solid", borderColor: color["--border-1"], borderRadius: radius["--radius-card"], backgroundColor: color["--bg-card"], order: { default: 0, [narrow]: 2 } },
  first: { order: 0 },
  say: { animationName: enter, animationDuration: motion["--duration-move"], animationTimingFunction: motion["--ease-glide"] },
  title: { margin: 0, fontFamily: type["--font-title"], fontSize: type["--font-size-xl"], fontWeight: type["--weight-semibold"], lineHeight: 1.35, color: color["--text-1"] },
  why: { marginTop: space["--space-6"], marginBottom: 0, marginInline: 0, fontSize: type["--font-size-md"], fontWeight: type["--weight-regular"], lineHeight: 1.5, color: color["--text-2"] },
  buttons: { display: "flex", gap: space["--space-8"], marginTop: space["--space-12"] },
  shares: { display: "flex", alignItems: "center", gap: space["--space-24"] },
  ring: { position: "relative", flex: "none", width: 124, height: 124 },
  svg: { display: "block", width: "100%", height: "100%", transform: "rotate(-90deg)" },
  track: { fill: "none", stroke: color["--bg-active"], strokeWidth: 12 },
  arc: { fill: "none", strokeWidth: 12 },
  centre: { position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" },
  big: { fontSize: type["--font-size-xl"], fontWeight: type["--weight-semibold"], lineHeight: 1.3, color: color["--text-1"], whiteSpace: "nowrap" },
  dim: { fontSize: type["--font-size-xs"], color: color["--text-3"], whiteSpace: "nowrap" },
  legend: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: space["--space-8"] },
  entry: { display: "flex", alignItems: "center", gap: space["--space-8"], fontSize: type["--font-size-sm"], lineHeight: "16px", color: color["--text-2"] },
  dot: { flex: "none", width: 10, height: 10, borderRadius: radius["--radius-mark"] },
  amount: { marginLeft: "auto", color: color["--text-1"], whiteSpace: "nowrap", textAlign: "right" },
  budget: { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: space["--space-12"] },
  tile: { display: "flex", flexDirection: "column", gap: space["--space-2"], minWidth: 0 },
  head: { marginTop: 0, marginInline: 0, marginBottom: space["--space-12"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "16px", color: color["--text-3"] },
  apps: { display: "flex", flexDirection: "column", gap: space["--space-8"] },
  app: { display: "grid", gridTemplateColumns: "104px minmax(0, 1fr) 56px", alignItems: "center", gap: space["--space-10"], fontSize: type["--font-size-sm"], lineHeight: "16px" },
  appName: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: color["--text-2"] },
  bar: { height: 6, borderRadius: radius["--radius-pill"], backgroundColor: color["--bg-active"], overflow: "hidden" },
  barOn: { display: "block", height: "100%", borderRadius: radius["--radius-pill"] },
  ask: { display: "flex", flexDirection: "column", gap: space["--space-10"], order: { default: 0, [narrow]: 3 } },
  field: { width: "100%", height: 40, boxSizing: "border-box", fontSize: type["--font-size-md"] },
  verdict: { display: "flex", flexDirection: "column", gap: space["--space-4"], paddingInline: space["--space-4"], fontSize: type["--font-size-md"], lineHeight: 1.5, color: color["--text-2"] },
});
