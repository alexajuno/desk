import * as stylex from "@stylexjs/stylex";
import { color, space } from "./tokens.stylex";

export function ViewDot({ hidden, inline }: { hidden?: boolean; inline?: boolean }) {
  return <span hidden={hidden} {...stylex.props(s.dot, inline && s.inline)} />;
}

const s = stylex.create({
  dot: { position: "absolute", top: 0, right: 0, width: 7, height: 7, borderRadius: "50%", backgroundColor: color["--accent"] },
  inline: { position: "static", marginLeft: space["--space-2"] },
});
