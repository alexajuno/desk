import * as stylex from "@stylexjs/stylex";
import { cloneElement, type ButtonHTMLAttributes, type ReactElement } from "react";
import { sx } from "./sx";
import { color, part, shadow } from "./tokens.stylex";

export function RoundButton({ kind, icon, children, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className"> & { kind: "send" | "stop" | "ghost"; icon: ReactElement<{ className?: string }> }) {
  return (
    <button type="button" {...rest} {...stylex.props(s.round, s[kind])}>
      {kind === "stop" ? icon : cloneElement(icon, sx("glyph", s.glyph))}
      {children}
    </button>
  );
}

const fade = stylex.keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });

const RING = `0 0 0 0.5px ${color["--ring-btn"]}, ${shadow["--shadow-panel"]}`;

const s = stylex.create({
  round: { flex: "none", width: 28, padding: 0, justifyContent: "center", borderRadius: part["--round-radius"] },
  glyph: { width: 14, height: 14 },
  send: {
    position: "relative",
    backgroundColor: { default: color["--btn"], ":not(:disabled):hover": color["--btn-hover"] },
    color: { default: color["--text-3"], ":not(:disabled):hover": color["--text-2"] },
    boxShadow: { default: RING, ":not(:disabled):hover": `0 0 0 0.5px ${color["--ring-btn-hover"]}, ${shadow["--shadow-panel"]}` },
  },
  stop: {
    backgroundColor: color["--btn-hover"],
    color: color["--text-1"],
    animationName: fade,
    animationDuration: "0.15s",
    animationTimingFunction: "ease",
  },
  ghost: {
    backgroundColor: { default: "transparent", ":hover": color["--btn-ghost-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
    color: { default: color["--text-3"], ":hover": color["--text-1"] },
  },
});
