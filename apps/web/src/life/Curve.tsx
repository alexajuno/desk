import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import type { CSSProperties } from "react";
import { color, space, type } from "../ui/tokens.stylex";
import { life, type Page } from "./store";
import { money } from "./words";

export const Curve = observer(function Curve({ d }: { d: Page }) {
  const { first: FIRST, last: LAST, lives } = d.ahead, { target } = lives[life.life];
  const end = Math.min(LAST, (life.planYear ?? LAST) + 2), span = end - FIRST + 1, top = target * 1.18;
  const x = (year: number) => ((year + 1 - FIRST) / span) * 100;
  const y = (v: number) => 100 - (Math.min(v, top * 3) / top) * 100;
  const line = (series: number[]): CSSProperties => ({ d: `path("M0 100 ${series.map((v, i) => `L${x(FIRST + i).toFixed(2)} ${y(v).toFixed(2)}`).join(" ")}")` }) as CSSProperties;
  const year = life.freeYear, plan = life.planYear;
  const at = (y: number) => ({ left: `${x(y)}%` });
  return (
    <figure {...stylex.props(s.figure)} aria-label={`Savings reach ${money(target)} in ${year ?? `later than ${LAST}`}`}>
      <div {...stylex.props(s.plot)}>
        <svg {...stylex.props(s.svg)} viewBox="0 0 100 100" preserveAspectRatio="none">
          <path {...stylex.props(s.line, s.goal)} d={`M0 ${y(target)} H100`} />
          {life.trying && <path {...stylex.props(s.line, s.plan)} style={line(life.plan!.savings)} />}
          <path {...stylex.props(s.line, s.path)} style={line(life.path!.savings)} />
        </svg>
        <span {...stylex.props(s.goalName)} style={{ top: `${y(target)}%` }}>{money(target)}</span>
        {year !== null && <span {...stylex.props(s.dot)} style={{ ...at(year), top: `${y(target)}%` }} />}
      </div>
      <div {...stylex.props(s.axis)}>
        <span {...stylex.props(s.tick, s.first)}>{FIRST}</span>
        {life.trying && plan !== null && <span {...stylex.props(s.tick)} style={at(plan)}>{plan}</span>}
        {year !== null ? <span {...stylex.props(s.tick, s.here)} style={at(year)}>{year}</span> : <span {...stylex.props(s.tick, s.last)}>{LAST}</span>}
      </div>
    </figure>
  );
});

const s = stylex.create({
  figure: { marginTop: 32, marginInline: 0, marginBottom: 0 },
  plot: { position: "relative", height: 168, borderBottomWidth: 1, borderBottomStyle: "solid", borderBottomColor: color["--border-2"], overflow: "hidden" },
  svg: { position: "absolute", inset: 0, width: "100%", height: "100%" },
  line: { fill: "none", vectorEffect: "non-scaling-stroke", strokeLinejoin: "round", transitionProperty: "d", transitionDuration: "0.35s", transitionTimingFunction: "ease" },
  goal: { stroke: color["--text-5"], strokeWidth: 1, strokeDasharray: "3 4" },
  plan: { stroke: color["--text-5"], strokeWidth: 1.5 },
  path: { stroke: color["--text-1"], strokeWidth: 1.75 },
  goalName: { position: "absolute", left: 0, transform: "translateY(calc(-100% - 4px))", fontSize: type["--font-size-xs"], color: color["--text-3"] },
  dot: {
    position: "absolute", width: 9, height: 9, marginTop: -4.5, marginLeft: -4.5, borderRadius: "50%", backgroundColor: color["--text-1"], boxShadow: `0 0 0 3px ${color["--bg-panel"]}`,
    transitionProperty: "left", transitionDuration: "0.35s",
  },
  axis: { position: "relative", height: 24, marginTop: space["--space-6"], fontSize: type["--font-size-xs"] },
  tick: { position: "absolute", transform: "translateX(-50%)", color: color["--text-3"], transitionProperty: "left", transitionDuration: "0.35s" },
  first: { left: 0, transform: "none" },
  last: { right: 0, transform: "none" },
  here: { color: color["--text-1"], fontWeight: type["--weight-medium"] },
});
