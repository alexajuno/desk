import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes } from "react";
import { color, motion, radius, shadow, size, space, type } from "./tokens.stylex";

export type ToolbarButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className"> & {
  on?: boolean;
  xstyle?: stylex.StyleXStyles;
};

export function ToolbarButton({ on, xstyle, ...rest }: ToolbarButtonProps) {
  return <button type="button" data-ui="toolbar-button" {...rest} {...stylex.props(s.button, on && s.on, xstyle)} />;
}

export const toolbar = stylex.create({
  box: {
    display: "flex",
    gap: space["--space-2"],
    padding: space["--space-4"],
    zIndex: 10,
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-pop"],
    borderRadius: radius["--radius-field"],
    backgroundColor: color["--bg-pop"],
    boxShadow: shadow["--shadow-pop"],
  },
});

const s = stylex.create({
  button: {
    display: "grid",
    placeItems: "center",
    gap: space["--space-6"],
    minWidth: size["--control-md"],
    height: size["--control-md"],
    paddingBlock: 0,
    paddingInline: space["--space-6"],
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-control"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-pop-on"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
    color: { default: color["--text-2"], ":hover": color["--text-1"] },
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    whiteSpace: "nowrap",
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  on: { backgroundColor: color["--bg-pop-on"], backgroundPosition: "initial", color: color["--text-1"] },
});
