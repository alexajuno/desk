import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes } from "react";
import { color, motion, space, type } from "./tokens.stylex";

export type RailMarkProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className" | "children"> & {
  label: string;
  state: "on" | "read" | "ahead";
};

export function RailMark({ label, state, ...rest }: RailMarkProps) {
  return <button data-ui="rail-mark" type="button" aria-label={label} {...rest} {...stylex.props(s.mark, state === "on" ? s.on : state === "read" && s.read)} />;
}

const s = stylex.create({
  mark: {
    position: "relative",
    display: "block",
    alignItems: "center",
    gap: space["--space-6"],
    width: 16,
    height: "var(--pitch)",
    padding: 0,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: 0,
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    whiteSpace: "nowrap",
    color: color["--text-2"],
    backgroundColor: { default: "transparent", ":hover": color["--btn-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
    "::after": {
      content: "\"\"",
      position: "absolute",
      right: 0,
      top: "calc(50% - 1px)",
      width: 10,
      height: 2,
      borderRadius: 1,
      backgroundColor: { default: color["--text-5"], ":hover": color["--text-2"] },
    },
  },
  read: { "::after": { backgroundColor: { default: color["--text-4"], ":hover": color["--text-2"] } } },
  on: { "::after": { width: 16, backgroundColor: { default: color["--text-1"], ":hover": color["--text-1"] } } },
});
