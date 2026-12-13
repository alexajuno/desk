import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes, Ref } from "react";
import { color, motion, radius, shadow, space, type } from "./tokens.stylex";

export type SegmentProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "style" | "role"> & { on: boolean; ref?: Ref<HTMLButtonElement> };

export function Segment({ on, type: kind = "button", ...rest }: SegmentProps) {
  return <button data-ui="segment" type={kind} role="radio" aria-checked={on} {...rest} {...stylex.props(s.pick, on && s.on)} />;
}

const s = stylex.create({
  pick: {
    flex: 1,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: space["--space-6"],
    height: 28,
    paddingBlock: space["--space-6"],
    paddingInline: space["--space-8"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: "transparent",
    borderRadius: radius["--radius-button"],
    backgroundColor: { default: color["--bg-dp-layout"], ":hover": color["--bg-dp-layout-hover"] },
    boxShadow: {
      default: `0 0 0 0.5px ${color["--ring-dp"]}, ${shadow["--shadow-panel"]}`,
      ":hover": `0 0 0 0.5px ${color["--ring-dp-strong"]}, ${shadow["--shadow-panel"]}`,
    },
    color: { default: color["--text-tip-key"], ":hover": color["--text-tip"] },
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    whiteSpace: "nowrap",
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-state"]}, ${motion["--duration-state"]}`,
  },
  on: {
    backgroundColor: { default: color["--bg-dp-on"], ":hover": color["--bg-dp-on"] },
    boxShadow: { default: `0 0 0 0.5px ${color["--ring-dp-strong"]}`, ":hover": `0 0 0 0.5px ${color["--ring-dp-strong"]}` },
    color: { default: color["--text-dp-on"], ":hover": color["--text-dp-on"] },
  },
});
