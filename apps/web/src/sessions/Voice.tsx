import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { IconButton } from "../ui/IconButton";
import { GLYPH } from "../ui/icons";
import { radius } from "../ui/tokens.stylex";
import type { LiveSession } from "./live";
import { COUNTDOWN, voice, type Ear } from "./voice";

export const Dictate = observer(function Dictate({ s, ear, focus }: { s: LiveSession; ear: Ear; focus: () => void }) {
  const free = voice.listening && !voice.session;
  useEffect(() => { if (free) voice.attach(s, ear); }, [s, ear, free]);
  useEffect(() => () => voice.release(s), [s]);
  const on = voice.session === s;
  return (
    <IconButton className="voice-btn" label={on ? "Stop dictating" : "Dictate"} title={on ? "Stop dictating  Ctrl M" : "Dictate  Ctrl M"} icon={GLYPH.mic} on={on} aria-pressed={on}
      xstyle={[styles.mic, on && styles.live]}
      onClick={() => {
        if (on) return voice.finish();
        voice.start(s, ear);
        focus();
      }} />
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

const pulse = stylex.keyframes({ "50%": { opacity: 0.55 } });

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
    animationName: { default: pulse, "@media (prefers-reduced-motion: reduce)": "none" },
    animationDuration: "2s",
    animationTimingFunction: "ease-in-out",
    animationIterationCount: "infinite",
  },
});
