import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes } from "react";
import { color, motion, space, type } from "./tokens.stylex";

export type ShowLinesButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className"> & {
  xstyle?: stylex.StyleXStyles;
};

export function ShowLinesButton({ xstyle, ...rest }: ShowLinesButtonProps) {
  return <button type="button" data-ui="show-lines" {...rest} {...stylex.props(s.button, xstyle)} />;
}

const s = stylex.create({
  button: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: space["--space-6"],
    width: "100%",
    height: 22,
    padding: 0,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: 0,
    backgroundColor: { default: "transparent", ":hover": color["--bg-hover"] },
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
});
