import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes, Ref } from "react";
import { color, motion, radius, space } from "./tokens.stylex";

export type StripPartProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className"> & {
  on?: boolean;
  after?: boolean;
  wide?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

export function StripPart({ on, after, wide, ...rest }: StripPartProps) {
  return <button data-ui="strip-part" type="button" {...rest} {...stylex.props(s.part, wide && s.wide, after && s.after, on && s.on)} />;
}

const s = stylex.create({
  part: {
    position: "relative",
    flex: "none",
    display: "inline-flex",
    alignItems: "center",
    gap: space["--space-6"],
    height: 22,
    minWidth: 0,
    paddingBlock: 0,
    paddingInline: space["--space-6"],
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-control"],
    fontFamily: "inherit",
    fontSize: "inherit",
    fontWeight: "inherit",
    lineHeight: "inherit",
    fontVariantNumeric: "inherit",
    whiteSpace: "nowrap",
    color: "inherit",
    backgroundColor: { default: "transparent", ":hover": color["--bg-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  wide: { flex: "0 1 auto", gap: space["--space-8"] },
  after: {
    marginLeft: 9,
    "::before": {
      content: "\"\"",
      position: "absolute",
      left: -5,
      top: 5,
      bottom: 5,
      width: 1,
      backgroundColor: color["--border-2"],
    },
  },
  on: { color: color["--text-1"], backgroundColor: { default: color["--bg-active"], ":hover": color["--bg-active"] }, backgroundPosition: "initial" },
});
