import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes, InputHTMLAttributes } from "react";
import { color, motion, radius, shadow, space, type } from "./tokens.stylex";

export type LinkFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "style"> & { xstyle?: stylex.StyleXStyles };

export function LinkField({ xstyle, ...rest }: LinkFieldProps) {
  return <input {...rest} {...stylex.props(s.field, xstyle)} />;
}

export type LinkBarButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className"> & { xstyle?: stylex.StyleXStyles };

export function LinkBarButton({ xstyle, ...rest }: LinkBarButtonProps) {
  return <button type="button" data-ui="link-bar-button" {...rest} {...stylex.props(s.button, xstyle)} />;
}

export const linkBar = stylex.create({
  box: {
    display: "flex",
    alignItems: "center",
    padding: space["--space-4"],
    zIndex: 10,
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-link-bar"],
    borderRadius: radius["--radius-field"],
    backgroundColor: color["--bg-tip"],
    boxShadow: shadow["--shadow-panel"],
  },
});

const s = stylex.create({
  field: {
    boxSizing: "border-box",
    width: 211,
    height: 28,
    marginTop: 0,
    marginRight: space["--space-4"],
    marginBottom: 0,
    marginLeft: 0,
    paddingBlock: space["--space-6"],
    paddingInline: space["--space-12"],
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRightWidth: 1,
    borderRightStyle: "solid",
    borderRightColor: color["--rule-link-bar"],
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    outlineStyle: "none",
    outlineWidth: "medium",
    outlineColor: "currentcolor",
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: 400,
    lineHeight: "normal",
    color: color["--text-tip"],
  },
  button: {
    position: "relative",
    display: "grid",
    placeItems: "center",
    gap: space["--space-6"],
    width: 14,
    height: 14,
    marginBlock: 0,
    marginInline: 5,
    padding: 0,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-button"],
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    color: { default: color["--text-tip-key"], ":hover": color["--text-tip"] },
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    whiteSpace: "nowrap",
    cursor: "default",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
    "::before": { content: "''", position: "absolute", inset: -4 },
  },
});
