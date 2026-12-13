import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes, Ref } from "react";
import { color, motion, radius, space, type } from "./tokens.stylex";

export type BarButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "style"> & {
  tone?: "default" | "strong" | "dim";
  round?: boolean;
  text?: "xs" | "sm";
  xstyle?: stylex.StyleXStyles;
  ref?: Ref<HTMLButtonElement>;
};

export function BarButton({ tone = "default", round, text = "xs", xstyle, type: kind = "button", ...rest }: BarButtonProps) {
  return <button data-ui="bar-button" type={kind} {...rest} {...stylex.props(s.base, s[tone], round && s.round, text === "sm" && s.sm, xstyle)} />;
}

const s = stylex.create({
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: space["--space-6"],
    boxSizing: "border-box",
    height: 24,
    paddingBlock: 0,
    paddingInline: space["--space-8"],
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-pill"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-active"] },
    backgroundPosition: { default: "0px 0px", ":hover": "initial" },
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    whiteSpace: "nowrap",
    cursor: "pointer",
    outlineStyle: { default: null, ":focus-visible": "solid" },
    outlineWidth: { default: null, ":focus-visible": 1 },
    outlineColor: { default: null, ":focus-visible": color["--accent"] },
    outlineOffset: { default: null, ":focus-visible": 1 },
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
  },
  default: { color: { default: color["--text-2"], ":hover": color["--text-1"] } },
  strong: { color: color["--text-1"] },
  dim: { color: { default: color["--text-3"], ":hover": color["--text-1"] } },
  round: { width: 24, paddingInline: 0, justifyContent: "center" },
  sm: { fontSize: type["--font-size-sm"] },
});
