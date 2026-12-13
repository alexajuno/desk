import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes } from "react";
import { sx } from "./sx";
import { motion, space } from "./tokens.stylex";

export type BareButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className"> & {
  hook?: string;
  xstyle?: stylex.StyleXStyles;
};

export function BareButton({ hook, xstyle, ...rest }: BareButtonProps) {
  return <button type="button" data-ui="bare-button" {...rest} {...sx(hook, s.button, xstyle)} />;
}

const s = stylex.create({
  button: {
    display: "inline-flex",
    alignItems: "center",
    gap: space["--space-6"],
    padding: 0,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: 0,
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    fontFamily: "inherit",
    fontSize: "inherit",
    fontWeight: "inherit",
    lineHeight: "inherit",
    color: "inherit",
    textAlign: "left",
    whiteSpace: "nowrap",
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
});
