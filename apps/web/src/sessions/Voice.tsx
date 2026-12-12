import { observer } from "mobx-react-lite";
import { useEffect, type ReactNode } from "react";
import { VOICE } from "../ui/icons";
import type { LiveSession } from "./live";
import { voice } from "./voice";

const MIC_TITLE = {
  listening: "Mute",
  muted: "Unmute",
  working: "Talk now",
  speaking: "Interrupt",
} as const;

export const VoiceFoot = observer(function VoiceFoot({ s, runs }: { s: LiveSession; runs: ReactNode }) {
  useEffect(() => () => { if (voice.session === s) voice.stop(); }, [s]);
  const phase = voice.phase;
  return (
    <div className={`voice-foot ${phase}`}>
      <div className="voice-glow" />
      <div className="voice-line">
        {phase === "listening" && voice.heard ? <span className="voice-heard">{voice.heard}</span>
          : phase === "working" || phase === "speaking" ? <span className="voice-spark">{VOICE.spark}</span>
          : null}
      </div>
      <button type="button" className="voice-mic" title={MIC_TITLE[phase]} aria-pressed={phase === "muted"} onClick={() => voice.tap()}>
        {phase === "muted" ? VOICE.micOff : VOICE.mic}
      </button>
      <div className="voice-row">
        <span />
        {runs}
        <button type="button" className="voice-end" title="End voice mode" onClick={() => voice.stop()}>{VOICE.close}</button>
      </div>
    </div>
  );
});

export function VoiceStart() {
  return (
    <div className="voice-start">
      <span className="voice-spark">{VOICE.spark}</span>
      <p>Start chatting anytime</p>
    </div>
  );
}
