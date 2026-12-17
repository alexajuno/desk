import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes } from "react";
import { color, motion, radius } from "./tokens.stylex";

export type TickProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className" | "children" | "type"> & {
  label: string;
  on?: boolean;
  xstyle?: stylex.StyleXStyles;
};

export function Tick({ label, on, xstyle, ...rest }: TickProps) {
  return (
    <button data-ui="tick" type="button" aria-label={label} aria-pressed={on} title={label} {...rest} {...stylex.props(s.base, on && s.on, xstyle)}>
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...stylex.props(s.mark, on && s.markOn)}>
        <path d="M2 5.25l2 2 4-4.5" />
      </svg>
    </button>
  );
}

const s = stylex.create({
  base: {
    display: "inline-grid",
    placeItems: "center",
    flex: "none",
    boxSizing: "border-box",
    width: 18,
    height: 18,
    padding: 0,
    borderWidth: 1.5,
    borderStyle: "solid",
    borderColor: { default: color["--text-4"], ":hover": color["--text-2"] },
    borderRadius: radius["--radius-pill"],
    backgroundColor: "transparent",
    backgroundPosition: "0px 0px",
    color: color["--state-mark"],
    cursor: "pointer",
    transitionProperty: "background-color, border-color, transform",
    transitionDuration: motion["--duration-state"],
    transform: "scale(1)",
  },
  on: { borderColor: color["--state-done"], backgroundColor: color["--state-done"], transform: "scale(1.06)" },
  mark: { opacity: 0, transitionProperty: "opacity", transitionDuration: motion["--duration-state"] },
  markOn: { opacity: 1 },
});
