import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { Button } from "../ui/Button";
import { color, motion, space, type } from "../ui/tokens.stylex";
import { DayCalendar } from "./DayCalendar";
import { frame } from "./frame";
import { NAMES, now, USES, type Now, type Shown, type Use } from "./now";
import { Ring } from "./Ring";
import { life } from "./store";
import { arc, fill } from "./uses";
import { WeekChart } from "./WeekChart";
import { time } from "./words";

export const KeeperView = observer(function KeeperView() {
  useEffect(() => { void now.load(); void life.load(); }, []);
  const d = now.data, shown = now.shown;
  if (!d || !shown || !now.day) return null;
  const awake = USES.reduce((n, use) => n + (use === "sleep" ? 0 : shown.total[use]), 0);
  return (
    <div {...stylex.props(frame.view)}>
      <div {...stylex.props(frame.main, s.main)}>{now.span === "day" ? <DayCalendar day={now.day} /> : <WeekChart days={d.days} />}</div>
      <div {...stylex.props(frame.side)}>
        <Say d={d} />
        <section {...stylex.props(frame.card)}>
          <Ring big={time(shown.days > 1 ? Math.round(awake / 60) * 60 : awake)} small="on screens"
            slices={USES.map((use) => ({ name: NAMES[use], share: shown.total[use] / (shown.days * 1440), amount: time(shown.total[use]), arc: arc[use], fill: fill[use] }))} />
        </section>
        <Budget shown={shown} />
        <Apps shown={shown} />
      </div>
    </div>
  );
});

const Say = observer(function Say({ d }: { d: Now }) {
  const { decision } = d, said = now.said;
  const title = !decision ? "Nothing to decide now" : said === "accept" ? decision.done : said === "refuse" ? "Staying up" : decision.title;
  const line = !decision ? d.next : said === "accept" ? decision.after : said === "refuse" ? "Noted. It counts in Sunday’s review." : decision.why;
  return (
    <section {...stylex.props(frame.card, frame.first)}>
      <div {...stylex.props(s.say)} key={said ?? "ask"}>
        <h1 {...stylex.props(frame.title)}>{title}</h1>
        <p {...stylex.props(frame.why)}>{line}</p>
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

const Budget = observer(function Budget({ shown }: { shown: Shown }) {
  const rows = (["labour", "investment", "sleep"] as Use[]).map((use) => ({ use, of: now.budget(use) }));
  return (
    <section {...stylex.props(frame.card, s.budget)}>
      {rows.map(({ use, of }) => (
        <div key={use} {...stylex.props(s.tile)}>
          <span {...stylex.props(frame.dim)}>{NAMES[use]}</span>
          <span {...stylex.props(frame.big)}>{of ? `${Math.round((shown.total[use] / of) * 100)}%` : "Off"}</span>
          <span {...stylex.props(frame.dim)}>{of ? `of ${time(of)}` : "weekend"}</span>
        </div>
      ))}
    </section>
  );
});

function Apps({ shown }: { shown: Shown }) {
  const top = shown.apps.slice(0, 9), most = top[0]?.minutes ?? 1;
  return (
    <section {...stylex.props(frame.card)}>
      <h2 {...stylex.props(frame.head)}>Apps and sites</h2>
      <div {...stylex.props(s.apps)}>
        {top.map((a) => (
          <span key={`${a.name} ${a.kind} ${a.device}`} {...stylex.props(s.app)} title={`${NAMES[a.kind]}, on the ${a.device}`}>
            <span {...stylex.props(s.appName)}>{a.name}</span>
            <span {...stylex.props(frame.bar)}><span {...stylex.props(frame.barOn, fill[a.kind])} style={{ width: `${(a.minutes / most) * 100}%` }} /></span>
            <span {...stylex.props(frame.amount)}>{time(a.minutes)}</span>
          </span>
        ))}
      </div>
    </section>
  );
}

const enter = stylex.keyframes({ from: { opacity: 0, transform: "translateY(4px)" }, to: { opacity: 1, transform: "none" } });

const s = stylex.create({
  main: { display: "grid" },
  say: { animationName: enter, animationDuration: motion["--duration-move"], animationTimingFunction: motion["--ease-glide"] },
  buttons: { display: "flex", gap: space["--space-8"], marginTop: space["--space-12"] },
  budget: { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: space["--space-12"] },
  tile: { display: "flex", flexDirection: "column", gap: space["--space-2"], minWidth: 0 },
  apps: { display: "flex", flexDirection: "column", gap: space["--space-8"] },
  app: { display: "grid", gridTemplateColumns: "104px minmax(0, 1fr) 56px", alignItems: "center", gap: space["--space-10"], fontSize: type["--font-size-sm"], lineHeight: "16px" },
  appName: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: color["--text-2"] },
});
