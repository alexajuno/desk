import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useLayoutEffect } from "react";
import { IconButton } from "luic";
import { GLYPH } from "../ui/icons";
import { media } from "../ui/media.stylex";
import { color, motion, radius, size, space, type } from "../ui/tokens.stylex";
import { frame } from "../store/frame";
import type { LiveSession } from "./live";
import { COUNTDOWN, voice, type Ear } from "./voice";

export const Dictate = observer(function Dictate({ s, ear, focus }: { s: LiveSession; ear: Ear; focus: () => void }) {
  const free = voice.listening && !voice.session;
  useLayoutEffect(() => { if (free) voice.attach(s, ear); }, [s, ear, free]);
  useLayoutEffect(() => () => voice.release(s), [s]);
  const on = voice.session === s, live = on && voice.hearing;
  if (!frame.data?.dictates) return null;
  return (
    <IconButton className="voice-btn" label={on ? "Stop dictating" : "Dictate"} title={on ? "Stop dictating  Ctrl M" : "Dictate  Ctrl M"} on={on} aria-pressed={on}
      xstyle={[styles.mic, live && styles.live]}
      icon={<>
        <span {...stylex.props(styles.slot, live && styles.open)} aria-hidden="true">
          <span {...stylex.props(styles.clip)}><span {...stylex.props(styles.word)}>Listening</span></span>
        </span>
        <span {...stylex.props(styles.mark)} aria-hidden="true">
          <span {...stylex.props(styles.face, live && styles.gone)}>{GLYPH.mic}</span>
          <span {...stylex.props(styles.face, !live && styles.gone)}><Bars /></span>
        </span>
      </>}
      onClick={() => {
        if (on) return voice.finish();
        voice.start(s, ear);
        focus();
      }} />
  );
});

const REST = [0.4, 0.7, 0.4];

const Bars = observer(function Bars() {
  const [now, before, earlier] = voice.levels;
  return (
    <span {...stylex.props(styles.bars)}>
      {[before, now, earlier].map((level, i) => <span key={i} {...stylex.props(styles.bar)} style={{ transform: `scaleY(${REST[i] + level * (1 - REST[i])})` }} />)}
    </span>
  );
});

export function Countdown() {
  const p = stylex.props(styles.ring);
  return (
    <svg className={p.className} style={{ ...p.style, animationDuration: `${COUNTDOWN}ms` }} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="14" r="13.25" stroke="currentColor" strokeWidth="1.5" pathLength="1" strokeDasharray="1" transform="rotate(-90 14 14)" />
    </svg>
  );
}

const GROW = "0.3s";
const EASE = "cubic-bezier(0.4, 0, 0.2, 1)";

const fill = stylex.keyframes({ from: { strokeDashoffset: 1 }, to: { strokeDashoffset: 0 } });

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
  mic: {
    display: "inline-flex",
    width: "auto",
    borderRadius: radius["--radius-button"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    transitionDuration: motion["--duration-move"],
    transitionTimingFunction: EASE,
  },
  live: {
    color: { default: color["--on-fill"], ":hover:not(:disabled)": color["--on-fill"] },
    backgroundColor: { default: color["--danger"], ":hover:not(:disabled)": color["--danger"] },
    transitionDuration: GROW,
  },
  slot: {
    display: { default: "grid", [media.phone]: "none" },
    gridTemplateColumns: "0fr",
    opacity: 0,
    transitionProperty: { default: "grid-template-columns, opacity", [media.still]: "none" },
    transitionDuration: `${motion["--duration-move"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: EASE,
  },
  open: {
    gridTemplateColumns: "1fr",
    opacity: 1,
    transitionDuration: `${GROW}, ${motion["--duration-state"]}`,
    transitionDelay: `0s, ${motion["--duration-state"]}`,
  },
  clip: { display: "flex", justifyContent: "flex-end", minWidth: 0, overflow: "hidden" },
  word: { flexShrink: 0, paddingInlineStart: space["--space-10"], whiteSpace: "nowrap" },
  mark: {
    display: "grid",
    placeItems: "center",
    flexShrink: 0,
    width: size["--control-md"],
    height: size["--control-md"],
  },
  face: {
    display: "grid",
    placeItems: "center",
    gridArea: "1 / 1",
    transitionProperty: "opacity",
    transitionDuration: motion["--duration-move"],
    transitionTimingFunction: EASE,
  },
  gone: { opacity: 0 },
  bars: { display: "flex", alignItems: "center", gap: 2 },
  bar: {
    width: 2,
    height: 12,
    borderRadius: 1,
    backgroundColor: "currentColor",
    transitionProperty: "transform",
    transitionDuration: motion["--duration-quick"],
    transitionTimingFunction: "linear",
  },
});
