import * as stylex from "@stylexjs/stylex";
import { cloneElement, type ButtonHTMLAttributes, type ReactElement } from "react";
import { cls, join } from "./sx";
import { color, motion, radius, shadow, size, space, type } from "./tokens.stylex";

export type BarPillProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className"> & {
  icon?: ReactElement<{ className?: string }>;
  count?: number;
  on?: boolean;
  round?: boolean;
  xstyle?: stylex.StyleXStyles;
};

export function BarPill({ icon, count, on, round, xstyle, children, ...rest }: BarPillProps) {
  return (
    <button type="button" data-ui="bar-pill" {...rest} {...stylex.props(s.pill, round && s.round, on && s.on, xstyle)}>
      {icon && cloneElement(icon, { className: join(icon.props.className, cls(s.glyph)) })}
      {children}
      {count !== undefined && <span {...stylex.props(s.count)}>{count}</span>}
    </button>
  );
}

const quick = `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`;

const s = stylex.create({
  pill: {
    flex: "none",
    display: "inline-flex",
    alignItems: "center",
    gap: space["--space-6"],
    height: size["--control-md"],
    paddingBlock: 0,
    paddingInline: space["--space-10"],
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-pill"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    whiteSpace: "nowrap",
    backgroundColor: { default: color["--btn"], ":hover": color["--btn-ghost-hover"] },
    color: { default: color["--text-2"], ":hover": color["--text-1"] },
    boxShadow: {
      default: `0 0 0 0.5px ${color["--ring-btn"]}, ${shadow["--shadow-panel"]}`,
      ":hover": `0 0 0 0.5px ${color["--ring-btn-hover"]}, ${shadow["--shadow-panel"]}`,
    },
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: quick,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  round: { width: size["--control-md"], paddingInline: 0, justifyContent: "center" },
  on: { backgroundColor: color["--bg-tab-on"], color: color["--text-1"], boxShadow: `0 0 0 0.5px ${color["--ring-btn"]}` },
  glyph: { flex: "none", color: color["--text-3"] },
  count: { fontWeight: type["--weight-regular"], color: color["--text-3"] },
});
