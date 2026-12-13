import * as stylex from "@stylexjs/stylex";
import type { InputHTMLAttributes, ReactNode } from "react";
import { color, motion, radius, space, type } from "./tokens.stylex";

export type SwitchProps = Omit<InputHTMLAttributes<HTMLInputElement>, "style" | "className" | "type" | "checked" | "onChange"> & {
  on: boolean;
  change: (on: boolean) => void;
  small?: boolean;
  xstyle?: stylex.StyleXStyles;
};

export function Switch({ on, change, small, xstyle, ...rest }: SwitchProps) {
  const look = small ? sm : md;
  return (
    <input {...rest} type="checkbox" role="switch" checked={on} onChange={(e) => change(e.target.checked)}
      {...stylex.props(look.track, on && look.on, xstyle)} />
  );
}

export function SwitchLabel({ children, xstyle }: { children: ReactNode; xstyle?: stylex.StyleXStyles }) {
  return <label {...stylex.props(label.label, xstyle)}>{children}</label>;
}

const label = stylex.create({
  label: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-6"],
    fontSize: type["--font-size-xs"],
    color: color["--text-3"],
    cursor: "pointer",
    userSelect: "none",
  },
});

const sm = stylex.create({
  track: {
    appearance: "none",
    position: "relative",
    width: 22,
    height: 14,
    margin: 0,
    borderRadius: radius["--radius-pill"],
    backgroundColor: color["--bg-active"],
    boxShadow: `inset 0 0 0 0.5px ${color["--border-3"]}`,
    cursor: { default: "pointer", ":disabled": "default" },
    opacity: { default: null, ":disabled": 0.5 },
    transitionProperty: "background",
    transitionDuration: motion["--duration-state"],
    outlineStyle: { default: null, ":focus-visible": "solid" },
    outlineWidth: { default: null, ":focus-visible": 1 },
    outlineColor: { default: null, ":focus-visible": color["--accent"] },
    outlineOffset: { default: null, ":focus-visible": 1 },
    "::after": {
      content: "\"\"",
      position: "absolute",
      top: 2,
      left: 2,
      width: 10,
      height: 10,
      borderRadius: "50%",
      backgroundColor: color["--text-3"],
      transitionProperty: "transform, background",
      transitionDuration: `${motion["--duration-state"]}, ${motion["--duration-state"]}`,
      transitionTimingFunction: "ease, ease",
      transitionDelay: "0s, 0s",
    },
  },
  on: {
    backgroundColor: color["--accent"],
    "::after": { transform: "translateX(8px)", backgroundColor: color["--on-accent"] },
  },
});

const md = stylex.create({
  track: {
    appearance: "none",
    position: "relative",
    display: "flex",
    flex: "none",
    alignItems: "center",
    gap: space["--space-6"],
    width: 30,
    height: 20,
    margin: 0,
    borderRadius: 72,
    backgroundColor: color["--switch-off"],
    color: color["--text-3"],
    fontSize: type["--font-size-xs"],
    cursor: { default: "pointer", ":disabled": "default" },
    opacity: { default: null, ":disabled": 0.5 },
    userSelect: "none",
    transitionProperty: "background-color",
    transitionDuration: motion["--duration-state"],
    transitionTimingFunction: "ease-out",
    outlineStyle: { default: null, ":focus-visible": "solid" },
    outlineWidth: { default: null, ":focus-visible": 2 },
    outlineColor: { default: null, ":focus-visible": color["--accent"] },
    outlineOffset: { default: null, ":focus-visible": 2 },
    "::after": {
      content: "\"\"",
      position: "absolute",
      top: 3,
      left: 3,
      width: 14,
      height: 14,
      borderRadius: 7,
      backgroundColor: color["--switch-knob"],
      transitionProperty: "left",
      transitionDuration: motion["--duration-state"],
      transitionTimingFunction: "ease-out",
    },
  },
  on: {
    backgroundColor: color["--btn-primary"],
    "::after": { left: 13 },
  },
});
