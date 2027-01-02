import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, useLayoutEffect, useRef } from "react";
import { IconButton } from "luic";
import { GLYPH } from "../ui/icons";
import { media } from "luic/media.stylex";
import { color, motion, radius, size, space } from "luic/tokens.stylex";
import { frame } from "../store/frame";
import type { LiveSession } from "./live";
import { COUNTDOWN, voice, type Ear } from "./voice";

export const Dictate = observer(function Dictate({ s, ear, focus }: { s: LiveSession; ear: Ear; focus: () => void }) {
  const free = voice.listening && !voice.session, was = useRef(false);
  useLayoutEffect(() => { if (free) voice.attach(s, ear); }, [s, ear, free]);
  useLayoutEffect(() => () => voice.release(s), [s]);
  const on = voice.session === s;
  if (on) was.current = true;
  if (!frame.data?.dictates) return null;
  if (!on) return (
    <IconButton className="voice-btn" label="Dictate" title="Dictate  Ctrl M" round icon={GLYPH.mic} xstyle={[styles.press, was.current && styles.closing]}
      onClick={() => {
        voice.start(s, ear);
        focus();
      }} />
  );
  return (
    <div {...stylex.props(styles.pill)} role="group" aria-label="Dictation">
      <IconButton label="Cancel dictating" title="Cancel  Esc" size="sm" round icon={GLYPH.close} xstyle={[styles.press, styles.inPill, styles.cancel]} onClick={() => voice.discard()} />
      <Wave />
      <IconButton className="voice-btn" label="Stop dictating" title="Stop dictating  Ctrl M" size="sm" round icon={GLYPH.stop} xstyle={[styles.press, styles.inPill]} onClick={() => voice.finish()} />
    </div>
  );
});

const BARS = 14;
const DOTS = 3;
const STEP = 50;
const SWEEP = 1400;
const LOW = 1.5;
const HIGH = 16;

function dots(ms: number): (number | null)[] {
  const at = (ms % SWEEP) / SWEEP, first = Math.round((at < 0.5 ? at * 2 : 2 - at * 2) * (BARS - DOTS));
  return Array.from({ length: BARS }, (_, i) => (i >= first && i < first + DOTS ? 0 : null));
}

function Wave() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!, bars = [...el.children] as HTMLElement[], still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let heights: (number | null)[] = Array(BARS).fill(null), level = 0, drawn = 0, began = 0;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - drawn < STEP) return;
      drawn = now;
      if (voice.hearing) {
        level += (voice.level - level) * (voice.level > level ? 0.7 : 0.3);
        heights = still ? Array(BARS).fill(0) : [...heights.slice(1), Math.min(1, level * (0.5 + Math.random() * 0.8))];
        if (still) el.style.opacity = String(0.5 + level * 0.5);
      } else {
        began ||= now;
        heights = dots(still ? SWEEP / 4 : now - began);
      }
      bars.forEach((bar, i) => {
        bar.style.opacity = heights[i] === null ? "0" : "1";
        bar.style.height = `${LOW + (HIGH - LOW) * (heights[i] ?? 0)}px`;
      });
    };
    let frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <div ref={box} {...stylex.props(styles.wave)} aria-hidden="true">{Array.from({ length: BARS }, (_, i) => <span key={i} {...stylex.props(styles.bar)} />)}</div>;
}

export function Countdown() {
  const p = stylex.props(styles.ring);
  return (
    <svg className={p.className} style={{ ...p.style, animationDuration: `${COUNTDOWN}ms` }} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="14" r="13.25" stroke="currentColor" strokeWidth="1.5" pathLength="1" strokeDasharray="1" transform="rotate(-90 14 14)" />
    </svg>
  );
}

const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";
const PILL = 108;
const BUTTONS = 52;

const fill = stylex.keyframes({ from: { strokeDashoffset: 1 }, to: { strokeDashoffset: 0 } });
const fade = stylex.keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });
const open = stylex.keyframes({ from: { clipPath: "inset(0 0 0 80px round 14px)" }, to: { clipPath: "inset(0 round 14px)" } });
const close = stylex.keyframes({ from: { width: PILL }, to: { width: size["--control-md"] } });
const appear = stylex.keyframes({ from: { opacity: 0, filter: "blur(2px)", transform: "scale(0.8)" }, to: { opacity: 1, filter: "blur(0)", transform: "scale(1)" } });

const styles = stylex.create({
  ring: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    pointerEvents: "none",
    strokeDashoffset: 1,
    animationName: fill,
    animationTimingFunction: "linear",
    animationFillMode: "forwards",
  },
  pill: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    flexShrink: 1,
    boxSizing: "border-box",
    width: PILL,
    minWidth: { default: BUTTONS, [media.phone]: 76 },
    height: size["--control-md"],
    paddingInline: space["--space-2"],
    overflow: "hidden",
    borderRadius: radius["--radius-pill"],
    backgroundColor: color["--btn-soft"],
    animationName: { default: open, [media.still]: fade },
    animationDuration: "0.26s",
    animationTimingFunction: EASE,
  },
  press: {
    transform: { default: null, ":active": "scale(0.94)" },
    transitionProperty: { default: "background-color, color, transform", [media.still]: "background-color, color" },
  },
  inPill: {
    backgroundColor: { default: "transparent", ":hover:not(:disabled)": color["--btn-soft-hover"] },
    animationName: { default: appear, [media.still]: fade },
    animationDuration: motion["--duration-move"],
    animationTimingFunction: EASE,
  },
  cancel: { animationDelay: "60ms", animationFillMode: "backwards" },
  closing: {
    flexShrink: 1,
    minWidth: size["--control-md"],
    animationName: { default: close, [media.still]: fade },
    animationDuration: motion["--duration-move"],
    animationTimingFunction: EASE,
  },
  wave: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    flexGrow: 1,
    gap: 2.5,
    minWidth: 0,
    height: 16,
    marginInlineStart: -6,
    paddingInlineEnd: space["--space-4"],
    pointerEvents: "none",
    maskImage: "linear-gradient(to right, transparent, color-mix(in srgb, black 35%, transparent) 30%, black 75%)",
  },
  bar: {
    flexShrink: 0,
    width: 1.5,
    height: 1.5,
    borderRadius: 0.75,
    backgroundColor: color["--text-3"],
    opacity: 0,
    transitionProperty: { default: "height, opacity", [media.still]: "none" },
    transitionDuration: "90ms",
    transitionTimingFunction: "linear",
  },
});
