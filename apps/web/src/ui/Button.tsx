import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { join } from "./sx";
import { color, motion, radius, shadow, size, space, type } from "./tokens.stylex";

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style"> & {
  variant?: "default" | "primary" | "ghost";
  size?: "sm" | "md" | "lg";
  icon?: ReactNode;
  xstyle?: stylex.StyleXStyles;
  ref?: Ref<HTMLButtonElement>;
};

export function Button({ variant = "default", size: sz = "md", icon, children, className, xstyle, ...rest }: ButtonProps) {
  const p = stylex.props(styles.base, styles[variant], sizes[sz], xstyle);
  return (
    <button data-ui="button" {...rest} className={join(p.className, className)} style={p.style}>
      {icon}
      {children}
    </button>
  );
}

const styles = stylex.create({
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: space["--space-6"],
    boxSizing: "border-box",
    height: size["--control-md"],
    paddingBlock: 0,
    paddingInline: space["--space-10"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: "transparent",
    borderRadius: radius["--radius-button"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    whiteSpace: "nowrap",
    color: color["--text-2"],
    backgroundColor: { default: color["--btn"], ":hover:not(:disabled)": color["--btn-hover"] },
    cursor: { default: "pointer", ":disabled": "default" },
    opacity: { default: null, ":disabled": 0.5 },
    outlineStyle: { default: null, ":focus-visible": "solid" },
    outlineWidth: { default: null, ":focus-visible": 1 },
    outlineColor: { default: null, ":focus-visible": color["--accent"] },
    outlineOffset: { default: null, ":focus-visible": 1 },
    transitionProperty: "background-color, color",
    transitionDuration: motion["--duration-quick"],
  },
  default: {},
  primary: {
    color: color["--btn-primary-text"],
    backgroundColor: { default: color["--btn-primary"], ":hover:not(:disabled)": color["--btn-primary-hover"] },
    boxShadow: shadow["--shadow-panel"],
  },
  ghost: {
    color: { default: color["--text-3"], ":hover:not(:disabled)": color["--text-2"] },
    backgroundColor: { default: "transparent", ":hover:not(:disabled)": color["--btn-ghost-hover"] },
  },
});

const sizes = stylex.create({
  sm: { height: size["--control-sm"], paddingInline: space["--space-8"] },
  md: {},
  lg: { height: size["--control-lg"], paddingInline: space["--space-12"] },
});
