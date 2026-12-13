import * as stylex from "@stylexjs/stylex";
import { cloneElement, isValidElement, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { cls, join } from "./sx";
import { color, motion, radius, shadow, space, type } from "./tokens.stylex";

export type FloatPillProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style"> & { icon: ReactNode; xstyle?: stylex.StyleXStyles };

export function FloatPill({ icon, className, xstyle, children, ...rest }: FloatPillProps) {
  const p = stylex.props(s.pill, xstyle);
  return (
    <button data-ui="float-pill" type="button" {...rest} className={join(className, p.className)} style={p.style}>
      {isValidElement<{ className?: string }>(icon) ? cloneElement(icon as ReactElement<{ className?: string }>, { className: join(icon.props.className, cls(s.icon)) }) : icon}
      {children}
    </button>
  );
}

const s = stylex.create({
  pill: {
    display: "inline-flex",
    alignItems: "center",
    gap: space["--space-6"],
    height: 28,
    paddingBlock: 0,
    paddingInline: space["--space-10"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: "transparent",
    borderRadius: radius["--radius-button"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    whiteSpace: "nowrap",
    color: color["--text-2"],
    backgroundColor: { default: color["--btn"], ":hover": color["--btn-hover"] },
    boxShadow: `0 0 0 0.5px ${color["--ring-btn"]}, ${shadow["--shadow-pop"]}`,
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  icon: { width: 14, height: 14, color: color["--text-3"] },
});
