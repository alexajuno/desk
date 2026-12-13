import * as stylex from "@stylexjs/stylex";
import { cloneElement, type ReactNode } from "react";
import { GLYPH } from "./icons";
import { cls, join } from "./sx";
import { color, radius, size, space, type } from "./tokens.stylex";

export type CheckChipProps = {
  on: boolean;
  change: (on: boolean) => void;
  title?: string;
  children: ReactNode;
  xstyle?: stylex.StyleXStyles;
};

export function CheckChip({ on, change, title, children, xstyle }: CheckChipProps) {
  return (
    <label title={title} {...stylex.props(s.label, xstyle)}>
      <input type="checkbox" checked={on} onChange={(e) => change(e.target.checked)} {...stylex.props(s.input, stylex.defaultMarker())} />
      <span {...stylex.props(s.box, on && s.boxOn)}>{on && TICK}</span>
      {children}
    </label>
  );
}

const s = stylex.create({
  label: {
    flex: "none",
    display: "flex",
    alignItems: "center",
    gap: space["--space-6"],
    height: size["--control-sm"],
    paddingBlock: 0,
    paddingInline: space["--space-8"],
    borderRadius: radius["--radius-control"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    color: { default: color["--text-3"], ":hover": color["--text-1"] },
    backgroundColor: { default: null, ":hover": color["--bg-active"] },
    cursor: "pointer",
    userSelect: "none",
    outlineStyle: { default: null, [stylex.when.descendant(":focus-visible")]: "solid" },
    outlineWidth: { default: null, [stylex.when.descendant(":focus-visible")]: 2 },
    outlineColor: { default: null, [stylex.when.descendant(":focus-visible")]: color["--accent"] },
    outlineOffset: { default: null, [stylex.when.descendant(":focus-visible")]: -2 },
  },
  input: { position: "absolute", opacity: 0, width: 0, height: 0 },
  box: {
    flex: "none",
    display: "grid",
    placeItems: "center",
    boxSizing: "border-box",
    width: size["--icon-sm"],
    height: size["--icon-sm"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--text-3"],
    borderRadius: 3,
  },
  boxOn: { backgroundColor: color["--accent"], borderColor: color["--accent"] },
  tick: { flex: "none", width: 10, height: 10, color: color["--on-accent"] },
});

const TICK = cloneElement(GLYPH.check, { className: join(GLYPH.check.props.className, cls(s.tick)) });
