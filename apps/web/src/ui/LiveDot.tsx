import * as stylex from "@stylexjs/stylex";
import { LiveDot, type Live } from "luic";
import { observer } from "mobx-react-lite";
import { extras } from "../frame/theme";
import { color, shadow, space } from "./tokens.stylex";

export { LiveDot, type Live } from "luic";

export const SessionDots = observer(function SessionDots({ dots }: { dots: { key: string; state: Live; hang: number }[] }) {
  const noel = extras.decor === "noel";
  return (
    <span {...stylex.props(s.dots, noel && s.wire, noel && dots.length === 1 && s.thread)}>
      {dots.map((d) => (
        <LiveDot key={d.key} state={d.state} still
          xstyle={[dyn.hang(d.hang) as unknown as stylex.StyleXStyles, s.small, noel && s.bauble, noel && d.state !== "replied" && s.clip, noel && glows[d.state || "none"]]} />
      ))}
    </span>
  );
});

const s = stylex.create({
  small: { width: 6, height: 6 },
  bauble: { position: "relative", width: 8, height: 8, marginTop: "calc(var(--hang, 1) * 7px)" },
  clip: { backgroundClip: "padding-box" },
  dots: { display: "flex", alignItems: "center", gap: 3 },
  wire: {
    position: "relative",
    gap: space["--space-4"],
    alignItems: "flex-start",
    height: 18,
    paddingTop: 1,
    "::before": {
      content: "\"\"",
      position: "absolute",
      top: 1,
      left: 4,
      right: 4,
      height: 7,
      boxSizing: "border-box",
      borderTopWidth: 0,
      borderTopStyle: "none",
      borderTopColor: "currentcolor",
      borderLeftWidth: 1,
      borderRightWidth: 1,
      borderBottomWidth: 1,
      borderLeftStyle: "solid",
      borderRightStyle: "solid",
      borderBottomStyle: "solid",
      borderLeftColor: "var(--decor-gold)",
      borderRightColor: "var(--decor-gold)",
      borderBottomColor: "var(--decor-gold)",
      borderTopLeftRadius: 0,
      borderTopRightRadius: 0,
      borderBottomRightRadius: "50% 100%",
      borderBottomLeftRadius: "50% 100%",
      pointerEvents: "none",
    },
  },
  thread: {
    "::before": {
      left: "calc(50% - 0.5px)",
      right: "auto",
      width: 0,
      height: 4,
      borderRightWidth: 0,
      borderBottomWidth: 0,
      borderRightStyle: "none",
      borderBottomStyle: "none",
      borderRightColor: "currentcolor",
      borderBottomColor: "currentcolor",
      borderLeftWidth: 1,
      borderBottomRightRadius: 0,
      borderBottomLeftRadius: 0,
    },
  },
});

const dyn = stylex.create({ hang: (n: number) => ({ "--hang": n }) });

const glows = stylex.create({
  none: { boxShadow: shadow["--live-glow"] },
  off: { boxShadow: shadow["--live-glow"] },
  idle: { boxShadow: shadow["--live-glow-idle"] },
  working: { boxShadow: shadow["--live-glow-working"] },
  asks: { boxShadow: shadow["--live-glow-asks"] },
  replied: { boxShadow: shadow["--live-glow-replied"] },
  closed: {},
});
