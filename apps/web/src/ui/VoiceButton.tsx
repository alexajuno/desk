import * as stylex from "@stylexjs/stylex";
import { cloneElement, isValidElement, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { cls, join } from "./sx";
import { color, motion, shadow, space, type } from "./tokens.stylex";

export type VoiceButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className" | "children"> & {
  kind: "mic" | "end";
  icon: ReactNode;
  muted?: boolean;
  xstyle?: stylex.StyleXStyles;
};

export function VoiceButton({ kind, icon, muted, xstyle, ...rest }: VoiceButtonProps) {
  const glyph = isValidElement<{ className?: string }>(icon)
    ? cloneElement(icon as ReactElement<{ className?: string }>, { className: join(icon.props.className, cls(kind === "mic" ? s.micGlyph : s.endGlyph)) })
    : icon;
  return <button data-ui="voice-button" type="button" {...rest} {...stylex.props(s.base, s[kind], muted && s.muted, xstyle)}>{glyph}</button>;
}

const s = stylex.create({
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: space["--space-6"],
    padding: 0,
    borderRadius: "50%",
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    whiteSpace: "nowrap",
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  mic: {
    width: 52,
    height: 52,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--border-2"],
    backgroundColor: { default: color["--bg-raised"], ":hover": color["--bg-hover"] },
    color: color["--text-1"],
    boxShadow: shadow["--shadow-pop"],
  },
  muted: { backgroundColor: { default: color["--bg-active"], ":hover": color["--bg-active"] }, color: color["--text-3"] },
  end: {
    width: 36,
    height: 36,
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: "transparent",
    backgroundColor: { default: color["--text-1"], ":hover": color["--text-2"] },
    color: color["--bg-panel"],
  },
  micGlyph: { width: 22, height: 22 },
  endGlyph: { width: 18, height: 18 },
});
