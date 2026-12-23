import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { BareButton } from "../ui/BareButton";
import { color, motion, radius, space, type } from "../ui/tokens.stylex";
import { NAMES, now, type Day, type Use } from "./now";
import { fill } from "./uses";
import { time } from "./words";

const DAY = 1440;
const MARKS = [0, 4, 8, 12, 16, 20, 24];
const STACK: Use[] = ["other", "leisure", "investment", "labour", "sleep"];
const share = (minutes: number) => `${(minutes / DAY) * 100}%`;

export const WeekChart = observer(function WeekChart({ days }: { days: Day[] }) {
  return (
    <section aria-label="The last 7 days" {...stylex.props(s.card)}>
      <div {...stylex.props(s.plot)}>
        {MARKS.map((h) => (
          <span key={h} {...stylex.props(s.mark)} style={{ bottom: share(h * 60) }}><span {...stylex.props(s.markText)}>{h}h</span></span>
        ))}
        <div {...stylex.props(s.columns)}>
          {days.map((d, i) => (
            <BareButton key={d.day} xstyle={s.column} onClick={() => now.pick(i)} aria-label={`Open ${label(d.day)}`}>
              {STACK.filter((use) => d.total[use] > 0).map((use) => (
                <span key={use} {...stylex.props(s.part, fill[use])} style={{ height: `calc(${share(d.total[use])} - 2px)` }} title={`${NAMES[use]}, ${time(d.total[use])}`} />
              ))}
            </BareButton>
          ))}
        </div>
      </div>
      <div {...stylex.props(s.names)}>
        {days.map((d, i) => <span key={d.day} {...stylex.props(s.name, i === days.length - 1 && s.today)}>{label(d.day)}</span>)}
      </div>
    </section>
  );
});

const label = (day: string) => new Date(`${day}T00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" });

const s = stylex.create({
  card: {
    display: "flex", flexDirection: "column", minWidth: 0, boxSizing: "border-box", minHeight: 420, paddingTop: space["--space-24"], paddingRight: space["--space-24"], paddingBottom: space["--space-16"], paddingLeft: 52,
    borderWidth: 1, borderStyle: "solid", borderColor: color["--border-1"], borderRadius: radius["--radius-card"], backgroundColor: color["--bg-card"],
  },
  plot: { position: "relative", flex: 1 },
  mark: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: color["--border-1"] },
  markText: { position: "absolute", right: "100%", top: "50%", transform: "translateY(-50%)", marginRight: space["--space-10"], fontSize: type["--font-size-xs"], lineHeight: 1, color: color["--text-4"] },
  columns: { position: "absolute", inset: 0, display: "flex", gap: "3%", paddingInline: "2%" },
  column: {
    flex: 1, minWidth: 0, flexDirection: "column", justifyContent: "flex-end", alignItems: "center", gap: space["--space-2"], opacity: { default: 1, ":hover": 0.85 },
    transitionProperty: "opacity", transitionDuration: motion["--duration-quick"], transitionTimingFunction: "ease", transitionDelay: "0s",
  },
  part: { display: "block", flex: "none", width: "100%", maxWidth: 64, borderRadius: radius["--radius-mark"] },
  names: { display: "flex", gap: "3%", paddingInline: "2%", paddingTop: space["--space-10"] },
  name: { flex: 1, minWidth: 0, textAlign: "center", fontSize: type["--font-size-sm"], color: color["--text-3"], whiteSpace: "nowrap" },
  today: { fontWeight: type["--weight-medium"], color: color["--text-1"] },
});
