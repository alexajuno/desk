import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { IconButton } from "../ui/IconButton";
import { GLYPH } from "../ui/icons";
import { media } from "../ui/media.stylex";
import { color, radius, space, type } from "../ui/tokens.stylex";
import type { LiveSession } from "./live";
import { COUNTDOWN, voice, type Ear } from "./voice";

export const Dictate = observer(function Dictate({ s, ear, focus }: { s: LiveSession; ear: Ear; focus: () => void }) {
  const free = voice.listening && !voice.session;
  useEffect(() => { if (free) voice.attach(s, ear); }, [s, ear, free]);
  useEffect(() => () => voice.release(s), [s]);
  const on = voice.session === s;
  return (
    <IconButton className="voice-btn" label={on ? "Stop dictating" : "Dictate"} title={on ? "Stop dictating  Ctrl M" : "Dictate  Ctrl M"} icon={on ? <Listening /> : GLYPH.mic} on={on} aria-pressed={on}
      xstyle={[styles.mic, on && styles.live]}
      onClick={() => {
        if (on) return voice.finish();
        voice.start(s, ear);
        focus();
      }} />
  );
});

const BARS = [0.6, 1, 0.75];

const Listening = observer(function Listening() {
  return (
    <>
      <span {...stylex.props(styles.bars)} aria-hidden="true">
        {BARS.map((share) => <span key={share} {...stylex.props(styles.bar)} style={{ transform: `scaleY(${0.3 + voice.level * share * 0.7})` }} />)}
      </span>
      <span {...stylex.props(styles.word)}>Listening</span>
    </>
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
    borderRadius: radius["--radius-button"],
  },
  live: {
    display: "inline-flex",
    alignItems: "center",
    gap: space["--space-6"],
    width: "auto",
    paddingInline: space["--space-8"],
    borderRadius: radius["--radius-pill"],
    color: { default: color["--on-fill"], ":hover:not(:disabled)": color["--on-fill"] },
    backgroundColor: { default: color["--danger"], ":hover:not(:disabled)": color["--danger"] },
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
  },
  bars: { display: "flex", alignItems: "center", gap: 2 },
  bar: {
    width: 2,
    height: 12,
    borderRadius: 1,
    backgroundColor: "currentColor",
    transitionProperty: "transform",
    transitionDuration: "100ms",
    transitionTimingFunction: "linear",
  },
  word: { display: { default: "inline", [media.phone]: "none" } },
});
