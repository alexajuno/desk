import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import type { CSSProperties } from "react";
import { extras } from "../frame/theme";
import { media } from "./media.stylex";
import { color, motion, shadow, space } from "./tokens.stylex";

export type Live = "idle" | "working" | "asks" | "replied" | "closed" | "off" | "";

const breathe = stylex.keyframes({ "50%": { opacity: 0.4 } });

export function LiveDot({ state, still, as: Tag = "span", title, xstyle, style }: {
  state: Live; still?: boolean; as?: "span" | "i"; title?: string; xstyle?: stylex.StyleXStyles; style?: CSSProperties;
}) {
  const p = stylex.props(s.dot, tones[state || "none"], state === "working" && !still && s.breathe, xstyle);
  return <Tag className={p.className} style={style} title={title} />;
}

export const SessionDots = observer(function SessionDots({ dots }: { dots: { key: string; state: Live; hang: number }[] }) {
  const noel = extras.decor === "noel";
  return (
    <span {...stylex.props(s.dots, noel && s.wire, noel && dots.length === 1 && s.thread)}>
      {dots.map((d) => (
        <LiveDot key={d.key} as="i" state={d.state} still style={{ "--hang": d.hang } as CSSProperties}
          xstyle={[s.small, noel && s.bauble, noel && d.state !== "replied" && s.clip, noel && glows[d.state || "none"]]} />
      ))}
    </span>
  );
});

const s = stylex.create({
  dot: {
    flex: "none",
    width: 8,
    height: 8,
    borderRadius: "50%",
    backgroundColor: color["--text-4"],
    transitionProperty: "background-color",
    transitionDuration: motion["--duration-move"],
  },
  breathe: {
    animationName: { default: breathe, [media.still]: "none" },
    animationDuration: { default: "2s", [media.still]: "0s" },
    animationTimingFunction: { default: "ease-in-out", [media.still]: "ease" },
    animationIterationCount: { default: "infinite", [media.still]: 1 },
  },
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

const tones = stylex.create({
  none: {},
  off: {},
  idle: { backgroundColor: color["--state-review"] },
  working: { backgroundColor: color["--state-running"] },
  asks: { backgroundColor: color["--state-waiting"] },
  replied: { backgroundColor: color["--live-replied"] },
  closed: { backgroundColor: "transparent", boxShadow: `inset 0 0 0 1.5px ${color["--text-4"]}` },
});

const glows = stylex.create({
  none: { boxShadow: shadow["--live-glow"] },
  off: { boxShadow: shadow["--live-glow"] },
  idle: { boxShadow: shadow["--live-glow-idle"] },
  working: { boxShadow: shadow["--live-glow-working"] },
  asks: { boxShadow: shadow["--live-glow-asks"] },
  replied: { boxShadow: shadow["--live-glow-replied"] },
  closed: {},
});
