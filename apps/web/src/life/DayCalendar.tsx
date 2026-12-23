import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { Fragment } from "react";
import { color, motion, radius, space, type } from "../ui/tokens.stylex";
import { NAMES, now, type Block, type Day, type Use } from "./now";
import { soft } from "./uses";
import { time } from "./words";

const FIRST = 360;
const LAST = 1500;
const HOURS = Array.from({ length: (LAST - FIRST) / 60 }, (_, i) => FIRST / 60 + i);
const at = (minute: number) => `${((Math.max(FIRST, Math.min(LAST, minute)) - FIRST) / (LAST - FIRST)) * 100}%`;
const tall = (from: number, to: number) => `calc(${((Math.min(LAST, to) - Math.max(FIRST, from)) / (LAST - FIRST)) * 100}% - 2px)`;
export const clock = (minute: number) => `${Math.floor(minute / 60) % 24}:${String(minute % 60).padStart(2, "0")}`;
const inView = (b: { from: number; to: number }) => b.to > FIRST && b.from < LAST;

export const DayCalendar = observer(function DayCalendar({ day }: { day: Day }) {
  const today = now.isToday, decision = today ? now.data!.decision : null;
  const minute = now.data!.now;
  return (
    <section aria-label="The day" {...stylex.props(s.card)}>
      <div {...stylex.props(s.head)}><span /><span>Laptop</span><span>Phone</span></div>
      <div {...stylex.props(s.grid)}>
        {HOURS.map((h) => (
          <Fragment key={h}>
            <span {...stylex.props(s.hour)} style={{ top: at(h * 60) }}>{h % 24}:00</span>
            <span {...stylex.props(s.rule)} style={{ top: at(h * 60) }} />
          </Fragment>
        ))}
        <div {...stylex.props(s.column, s.laptop)}>{day.laptop.filter(inView).map((b) => <Part key={b.from} b={b} />)}</div>
        <div {...stylex.props(s.column, s.phone)}>{day.phone.filter(inView).map((b) => <Part key={b.from} b={b} />)}</div>
        <div {...stylex.props(s.column, s.both)}>
          {day.sleep.filter(inView).map((n) => <Part key={n.from} b={{ kind: "sleep", from: n.from, to: n.to, name: "Sleep", more: "" }} />)}
          {decision && now.said !== "refuse" && (
            <div {...stylex.props(s.block, soft.sleep, s.planned, now.said === "accept" && s.set)} style={{ top: at(decision.from), height: tall(decision.from, decision.to) }}>
              <span {...stylex.props(s.name)}>{now.said === "accept" ? "Sleep" : "Sleep, if you stop at"} {now.said === "accept" ? "" : clock(decision.from)}</span>
              <span {...stylex.props(s.length)}>{time(decision.to - decision.from)}</span>
            </div>
          )}
        </div>
        {today && minute < LAST && <span {...stylex.props(s.now)} style={{ top: at(minute) }}><span {...stylex.props(s.nowText)}>{clock(minute)}</span></span>}
      </div>
    </section>
  );
});

function Part({ b }: { b: Block }) {
  const seen = Math.min(LAST, b.to) - Math.max(FIRST, b.from);
  const label = b.kind === "sleep" ? "Sleep" : b.name;
  return (
    <div {...stylex.props(s.block, soft[b.kind as Use], seen < 40 && s.slim)} style={{ top: at(b.from), height: tall(b.from, b.to) }}
      title={`${NAMES[b.kind]}: ${label}, ${clock(b.from)} to ${clock(b.to)}, ${time(b.to - b.from)}`}>
      {seen >= 25 && <>
        <span {...stylex.props(s.name)}>{label}</span>
        <span {...stylex.props(s.length)}>{time(b.to - b.from)}</span>
        {seen >= 60 && <span {...stylex.props(s.when)}>{clock(b.from)} to {clock(b.to)}</span>}
        {seen >= 120 && b.more && <span {...stylex.props(s.when)}>{b.more}</span>}
      </>}
    </div>
  );
}

const narrow = "@container (max-width: 899px)";
const GUTTER = 52;

const s = stylex.create({
  card: {
    display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0, borderWidth: 1, borderStyle: "solid", borderColor: color["--border-1"], borderRadius: radius["--radius-card"],
    backgroundColor: color["--bg-card"], overflow: "hidden",
  },
  head: {
    display: "grid", gridTemplateColumns: `${GUTTER}px 3fr 2fr`, columnGap: space["--space-6"], flex: "none", height: 36, alignItems: "center", paddingRight: space["--space-12"],
    borderBottomWidth: 1, borderBottomStyle: "solid", borderBottomColor: color["--border-1"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], color: color["--text-3"],
  },
  grid: { position: "relative", flex: 1, minHeight: { default: 684, [narrow]: 836 }, marginTop: space["--space-10"], marginRight: space["--space-12"], marginBottom: space["--space-6"] },
  hour: { position: "absolute", left: 0, width: GUTTER - 10, transform: "translateY(-50%)", textAlign: "right", fontSize: type["--font-size-xs"], lineHeight: 1, color: color["--text-4"] },
  rule: { position: "absolute", left: GUTTER, right: 0, height: 1, backgroundColor: color["--border-1"] },
  column: { position: "absolute", top: 0, bottom: 0, pointerEvents: "none" },
  laptop: { left: GUTTER, width: `calc((100% - ${GUTTER}px) * 0.6 - 3px)` },
  phone: { right: 0, width: `calc((100% - ${GUTTER}px) * 0.4 - 3px)` },
  both: { left: GUTTER, right: 0 },
  block: {
    position: "absolute", left: 0, right: 0, display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignContent: "start", columnGap: space["--space-8"], boxSizing: "border-box", overflow: "hidden", pointerEvents: "auto",
    marginTop: 1, paddingBlock: 2, paddingLeft: space["--space-8"], paddingRight: space["--space-8"], borderWidth: 0, borderLeftWidth: 3, borderStyle: "solid", borderRadius: radius["--radius-mark"],
    fontSize: type["--font-size-xs"], lineHeight: "16px",
  },
  slim: { paddingBlock: 0 },
  name: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: type["--weight-medium"], color: color["--text-1"] },
  when: { gridColumn: "1 / -1", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: color["--text-3"] },
  length: { flex: "none", color: color["--text-2"] },
  planned: {
    borderWidth: 1, borderLeftWidth: 1, borderStyle: "dashed", backgroundColor: "transparent", paddingBlock: space["--space-4"],
    transitionProperty: "background-color", transitionDuration: motion["--duration-move"], transitionTimingFunction: motion["--ease-glide"],
  },
  set: { borderWidth: 0, borderLeftWidth: 3, borderStyle: "solid", backgroundColor: color["--use-sleep-soft"] },
  now: { position: "absolute", left: GUTTER, right: 0, height: 2, marginTop: -1, borderRadius: radius["--radius-pill"], backgroundColor: color["--text-1"], pointerEvents: "none" },
  nowText: {
    position: "absolute", right: "100%", top: "50%", transform: "translateY(-50%)", marginRight: space["--space-4"], paddingInline: space["--space-4"], borderRadius: radius["--radius-mark"],
    backgroundColor: color["--text-1"], color: color["--bg-panel"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-medium"], lineHeight: "16px",
  },
});
