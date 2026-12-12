import { observer } from "mobx-react-lite";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { VOICE } from "../ui/icons";
import type { LiveSession } from "./live";
import { voice } from "./voice";

const MIC_TITLE = {
  listening: "Mute",
  muted: "Unmute",
  working: "Talk now",
} as const;

const LANG_TITLE = {
  en: "Listening in English. Switch to Vietnamese",
  vi: "Listening in Vietnamese. Switch to English",
} as const;

export const VoiceFoot = observer(function VoiceFoot({ s, runs }: { s: LiveSession; runs: ReactNode }) {
  useEffect(() => () => { if (voice.session === s) voice.stop(); }, [s]);
  const phase = voice.phase;
  return (
    <div className={`voice-foot ${phase}`}>
      <div className="voice-glow" />
      <div className="voice-line">
        {phase === "listening" && voice.heard ? <Heard text={voice.heard} />
          : phase === "working" ? <span className="voice-spark">{VOICE.spark}</span>
          : null}
      </div>
      <button type="button" className="voice-mic" title={MIC_TITLE[phase]} aria-pressed={phase === "muted"} onClick={() => voice.tap()}>
        {phase === "muted" ? VOICE.micOff : VOICE.mic}
      </button>
      <div className="voice-row">
        <button type="button" className="runs voice-lang" title={LANG_TITLE[voice.lang]} onClick={() => voice.switchLang()}>
          {voice.lang}
        </button>
        {runs}
        <button type="button" className="voice-end" title="End voice mode" onClick={() => voice.stop()}>{VOICE.close}</button>
      </div>
    </div>
  );
});

function Heard({ text }: { text: string }) {
  const box = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    if (box.current && words.current) setCut(words.current.offsetHeight > box.current.clientHeight);
  }, [text]);
  return (
    <div ref={box} className={`voice-heard${cut ? " cut" : ""}`}>
      <span ref={words}>{text}</span>
    </div>
  );
}

export function VoiceStart() {
  return (
    <div className="voice-start">
      <span className="voice-spark">{VOICE.spark}</span>
      <p>Start chatting anytime</p>
    </div>
  );
}
