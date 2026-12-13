import * as stylex from "@stylexjs/stylex";
import { media } from "./media.stylex";
import { color } from "./tokens.stylex";

const breathe = stylex.keyframes({ "50%": { opacity: 0.4 } });

export function WorkDot({ working, xstyle }: { working: boolean; xstyle?: stylex.StyleXStyles }) {
  return <span aria-hidden="true" {...stylex.props(s.dot, working ? s.working : s.idle, xstyle)} />;
}

const s = stylex.create({
  dot: { flex: "none", boxSizing: "border-box", width: 6, height: 6, borderRadius: "50%" },
  working: {
    backgroundColor: color["--state-running"],
    animationName: { default: breathe, [media.still]: "none" },
    animationDuration: { default: "2s", [media.still]: "0s" },
    animationTimingFunction: { default: "ease-in-out", [media.still]: "ease" },
    animationIterationCount: { default: "infinite", [media.still]: 1 },
  },
  idle: { boxShadow: `inset 0 0 0 1.25px ${color["--text-4"]}` },
});
