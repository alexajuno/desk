import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { IconButton } from "../ui/IconButton";
import { GLYPH } from "../ui/icons";
import { color, radius, size, type } from "../ui/tokens.stylex";
import type { LiveSession } from "./live";
import { COUNTDOWN, voice, type Ear } from "./voice";

const LANG_TITLE = {
  en: "Listening in English. Switch to Vietnamese",
  vi: "Listening in Vietnamese. Switch to English",
} as const;

export const Dictate = observer(function Dictate({ s, ear, focus, big }: { s: LiveSession; ear: Ear; focus: () => void; big?: boolean }) {
  useEffect(() => () => { if (voice.session === s) voice.stop(); }, [s]);
  const on = voice.session === s;
  return (
    <>
      {on && <IconButton label={LANG_TITLE[voice.lang]} icon={<span {...stylex.props(styles.lang)}>{voice.lang}</span>} xstyle={styles.mic}
        onClick={() => voice.switchLang()} />}
      <IconButton className="voice-btn" label={on ? "Stop dictating" : "Dictate"} title={on ? "Stop dictating  Ctrl M" : "Dictate  Ctrl M"} icon={GLYPH.mic} on={on} aria-pressed={on}
        xstyle={[styles.mic, big && styles.big, on && styles.live]}
        onClick={() => {
          if (on) return voice.stop();
          voice.start(s, ear);
          focus();
        }} />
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
  lang: {
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
  },
  mic: {
    borderRadius: radius["--radius-button"],
  },
  big: {
    width: size["--control-lg"],
    height: size["--control-lg"],
    borderRadius: radius["--radius-pill"],
    color: color["--on-accent"],
    backgroundColor: { default: color["--accent"], ":hover:not(:disabled)": color["--accent-hover"] },
  },
  live: {
    animationName: { default: pulse, "@media (prefers-reduced-motion: reduce)": "none" },
    animationDuration: "2s",
    animationTimingFunction: "ease-in-out",
    animationIterationCount: "infinite",
  },
});
