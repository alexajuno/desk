import * as stylex from "@stylexjs/stylex";
import { media } from "./media.stylex";
import { color, radius, space, type } from "./tokens.stylex";

export function AgentMark({ name, xstyle }: { name: string; xstyle?: stylex.StyleXStyles }) {
  return (
    <span title={`Added by ${name}`} {...stylex.props(s.mark, xstyle)}>
      <span {...stylex.props(s.disc)}>{name.slice(0, 1).toUpperCase()}</span>
      <span {...stylex.props(s.name)}>{name}</span>
    </span>
  );
}

const s = stylex.create({
  mark: { display: "inline-flex", alignItems: "center", flex: "none", gap: space["--space-6"] },
  disc: {
    display: "grid", placeItems: "center", width: 16, height: 16, borderRadius: radius["--radius-pill"],
    backgroundColor: color["--avatar-session"], color: color["--on-fill"],
    fontFamily: type["--font"], fontSize: 10, fontWeight: type["--weight-medium"], lineHeight: "normal",
  },
  name: {
    display: { default: null, [media.phone]: "none" },
    fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "normal", color: color["--text-3"],
  },
});
