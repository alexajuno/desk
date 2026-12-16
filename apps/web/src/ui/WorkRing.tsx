import * as stylex from "@stylexjs/stylex";
import { media } from "./media.stylex";
import { color } from "./tokens.stylex";

const turn = stylex.keyframes({ to: { transform: "rotate(1turn)" } });
const close = stylex.keyframes({ from: { opacity: 1 }, to: { opacity: 0, transform: "scale(1.25)" } });

export function WorkRing({ done }: { done?: boolean }) {
  return <span aria-hidden="true" {...stylex.props(s.ring, done ? s.done : s.turning)} />;
}

const s = stylex.create({
  ring: { position: "absolute", inset: -3, borderRadius: "50%", pointerEvents: "none" },
  turning: {
    backgroundImage: `conic-gradient(transparent 25%, ${color["--accent"]})`,
    maskImage: "radial-gradient(farthest-side, transparent calc(100% - 1.5px), black calc(100% - 1px))",
    animationName: { default: turn, [media.still]: "none" },
    animationDuration: { default: "1.1s", [media.still]: "0s" },
    animationTimingFunction: "linear",
    animationIterationCount: { default: "infinite", [media.still]: 1 },
  },
  done: {
    boxShadow: `inset 0 0 0 1.5px ${color["--accent"]}`,
    opacity: 0,
    animationName: { default: close, [media.still]: "none" },
    animationDuration: { default: "0.6s", [media.still]: "0s" },
    animationTimingFunction: "ease-out",
  },
});
