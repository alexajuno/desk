import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { color } from "./tokens.stylex";

const MOVING = "@media (prefers-reduced-motion: no-preference)";

const sweep = stylex.keyframes({ from: { backgroundPosition: "150% 0" }, to: { backgroundPosition: "-50% 0" } });

export const shimmer = stylex.create({
  sweep: {
    "--shimmer": { default: null, [MOVING]: color["--text-4"] },
    "--shimmer-band": { default: null, [MOVING]: color["--text-1"] },
    animationName: { default: null, [MOVING]: sweep },
    animationDuration: { default: null, [MOVING]: "2s" },
    animationTimingFunction: { default: null, [MOVING]: "linear" },
    animationIterationCount: { default: null, [MOVING]: "infinite" },
    backgroundImage: { default: null, [MOVING]: "linear-gradient(90deg, var(--shimmer) 40%, var(--shimmer-band) 50%, var(--shimmer) 60%)" },
    backgroundPosition: { default: null, [MOVING]: "0 0" },
    backgroundSize: { default: null, [MOVING]: "200% 100%" },
    backgroundClip: { default: null, [MOVING]: "text" },
    WebkitBackgroundClip: { default: null, [MOVING]: "text" },
  },
});

export function Shimmer({ xstyle, children }: { xstyle?: stylex.StyleXStyles; children: ReactNode }) {
  return <span {...stylex.props(shimmer.sweep, s.words, xstyle)}>{children}</span>;
}

const s = stylex.create({
  words: { color: { default: color["--text-3"], [MOVING]: "transparent" } },
});
