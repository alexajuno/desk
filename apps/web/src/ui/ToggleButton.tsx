import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes } from "react";
import { color, motion, radius, size, space, type } from "./tokens.stylex";

export type ToggleButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className"> & {
  on: boolean;
  xstyle?: stylex.StyleXStyles;
};

export function ToggleButton({ on, xstyle, ...rest }: ToggleButtonProps) {
  return <button type="button" data-ui="toggle-button" aria-pressed={on} {...rest} {...stylex.props(s.button, on && s.on, xstyle)} />;
}

const s = stylex.create({
  button: {
    display: "inline-flex",
    alignItems: "center",
    gap: space["--space-6"],
    height: size["--control-md"],
    paddingBlock: 0,
    paddingInline: space["--space-10"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: "transparent",
    borderRadius: radius["--radius-button"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-raised"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
    color: { default: color["--text-3"], ":hover": color["--text-1"] },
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
  on: { backgroundColor: color["--bg-active"], backgroundPosition: "initial", borderColor: color["--border-3"], color: color["--text-1"] },
});
