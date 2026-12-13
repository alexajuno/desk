import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes } from "react";
import { color, motion, radius, type } from "./tokens.stylex";

export function QuietButton({ kind, xstyle, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className"> & { kind: "more" | "line" | "step" | "bare" | "head"; xstyle?: stylex.StyleXStyles }) {
  return <button type="button" {...rest} {...stylex.props(s[kind], xstyle)} />;
}

const s = stylex.create({
  more: {
    height: 22,
    paddingBlock: 0,
    paddingInline: 8,
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: { default: color["--text-3"], ":hover": color["--text-2"] },
    backgroundColor: { default: "transparent", ":hover": color["--btn-ghost-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
  },
  line: {
    display: "block",
    height: "auto",
    padding: 0,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: 0,
    fontFamily: "inherit",
    fontSize: "inherit",
    fontWeight: "inherit",
    fontStyle: "inherit",
    lineHeight: "inherit",
    color: { default: color["--text-4"], ":hover": color["--text-2"] },
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    textAlign: "left",
    cursor: "pointer",
    transitionProperty: "color",
    transitionDuration: motion["--duration-quick"],
    transitionTimingFunction: "ease",
    transitionDelay: "0s",
  },
  step: {
    display: "block",
    height: 20,
    margin: 0,
    paddingBlock: 0,
    paddingInline: 6,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    color: { default: color["--text-4"], ":hover": color["--text-2"] },
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    textAlign: "left",
    cursor: "pointer",
  },
  head: {
    flex: "none",
    gap: 6,
    height: 28,
    paddingBlock: 0,
    paddingInline: 8,
    borderRadius: radius["--radius-control"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-icon-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    color: color["--text-1"],
  },
  bare: {
    display: "flex",
    flex: "none",
    alignItems: "center",
    gap: 2,
    height: "auto",
    padding: 0,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-control"],
    fontFamily: "inherit",
    fontSize: "inherit",
    fontWeight: "inherit",
    fontStyle: "inherit",
    lineHeight: "inherit",
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
  },
});
import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes, Ref } from "react";
import { color, motion, radius, space, type } from "./tokens.stylex";

export type QuietButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "style"> & {
  tone?: "default" | "strong" | "dim";
  round?: boolean;
  text?: "xs" | "sm";
  xstyle?: stylex.StyleXStyles;
  ref?: Ref<HTMLButtonElement>;
};

export function QuietButton({ tone = "default", round, text = "xs", xstyle, type: kind = "button", ...rest }: QuietButtonProps) {
  return <button data-ui="quiet-button" type={kind} {...rest} {...stylex.props(s.base, s[tone], round && s.round, text === "sm" && s.sm, xstyle)} />;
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
