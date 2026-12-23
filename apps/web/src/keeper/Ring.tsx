import * as stylex from "@stylexjs/stylex";
import { color, radius, space, type } from "../ui/tokens.stylex";
import { frame } from "./frame";

const R = 42;
const AROUND = 2 * Math.PI * R;

export interface Slice { name: string; share: number; amount: string; arc?: stylex.StyleXStyles; fill?: stylex.StyleXStyles }

export function Ring({ slices, big, small }: { slices: Slice[]; big: string; small: string }) {
  let from = 0;
  return (
    <div {...stylex.props(s.row)}>
      <span {...stylex.props(s.ring)}>
        <svg viewBox="0 0 100 100" aria-hidden="true" {...stylex.props(s.svg)}>
          <circle cx="50" cy="50" r={R} {...stylex.props(s.track)} />
          {slices.map((x) => {
            const long = x.share * AROUND, start = from;
            from += long;
            return x.arc && long > 2 && <circle key={x.name} cx="50" cy="50" r={R} strokeDasharray={`${long - 1.5} ${AROUND}`} strokeDashoffset={-start} {...stylex.props(s.arc, x.arc)} />;
          })}
        </svg>
        <span {...stylex.props(s.centre)}><span {...stylex.props(frame.big)}>{big}</span><span {...stylex.props(frame.dim)}>{small}</span></span>
      </span>
      <div {...stylex.props(s.legend)}>
        {slices.map((x) => <span key={x.name} {...stylex.props(s.entry)}><span {...stylex.props(s.dot, x.fill)} />{x.name}<span {...stylex.props(frame.amount)}>{x.amount}</span></span>)}
      </div>
    </div>
  );
}

const s = stylex.create({
  row: { display: "flex", alignItems: "center", gap: space["--space-16"] },
  ring: { position: "relative", flex: "none", width: 124, height: 124 },
  svg: { display: "block", width: "100%", height: "100%", transform: "rotate(-90deg)" },
  track: { fill: "none", stroke: color["--bg-active"], strokeWidth: 12 },
  arc: { fill: "none", strokeWidth: 12 },
  centre: { position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" },
  legend: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: space["--space-8"] },
  entry: { display: "flex", alignItems: "center", gap: space["--space-8"], fontSize: type["--font-size-sm"], lineHeight: "16px", color: color["--text-2"], whiteSpace: "nowrap" },
  dot: { flex: "none", width: 10, height: 10, borderRadius: radius["--radius-mark"], backgroundColor: color["--bg-active"] },
});
