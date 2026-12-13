import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes } from "react";
import { color, motion, type } from "./tokens.stylex";

export function QuietButton({ kind, xstyle, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className"> & { kind: "more" | "line" | "step"; xstyle?: stylex.StyleXStyles }) {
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
});
