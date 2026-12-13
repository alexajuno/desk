import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { IconButton } from "../ui/IconButton";
import { GLYPH } from "../ui/icons";
import { color, radius, shadow, space, type } from "../ui/tokens.stylex";
import { voice } from "./voice";
import "./voiceRun";

export const VoiceHost = observer(function VoiceHost() {
  if (!voice.listening || voice.session) return null;
  return (
    <div {...stylex.props(styles.pill)} role="status">
      <IconButton className="voice-btn" label="Stop dictating" title="Stop dictating  Ctrl M" icon={GLYPH.mic} on round
        onClick={() => voice.stop()} />
      <span>Listening for “desk, …”</span>
    </div>
  );
});

const styles = stylex.create({
  pill: {
    position: "fixed",
    left: "50%",
    transform: "translateX(-50%)",
    bottom: { default: "calc(var(--status-bar-h) + 80px)", "@media (max-width: 640px)": "calc(var(--floor) + 56px)" },
    zIndex: 40,
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    paddingBlock: space["--space-4"],
    paddingInlineStart: space["--space-4"],
    paddingInlineEnd: space["--space-12"],
    whiteSpace: "nowrap",
    backgroundColor: color["--bg-pop"],
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--border-pop"],
    borderRadius: radius["--radius-pill"],
    boxShadow: shadow["--shadow-pop"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    color: color["--text-2"],
  },
});
