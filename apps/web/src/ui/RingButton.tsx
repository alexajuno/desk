import * as stylex from "@stylexjs/stylex";
import { cloneElement, type ButtonHTMLAttributes, type ReactElement, type Ref } from "react";
import { join, sx } from "./sx";
import { color, motion, radius, shadow, size, space, type } from "./tokens.stylex";

export type RingButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "children"> & {
  label: string;
  icon: ReactElement<{ className?: string }>;
  text?: string;
  xstyle?: stylex.StyleXStyles;
  ref?: Ref<HTMLButtonElement>;
};

export function RingButton({ label, icon, text, title, className, xstyle, ...rest }: RingButtonProps) {
  const p = stylex.props(s.base, text !== undefined && s.pill, xstyle);
  return (
    <button data-ui="ring-button" aria-label={label} title={title ?? label} {...rest} className={join(p.className, className)} style={p.style}>
      {cloneElement(icon, sx(icon.props.className, s.icon))}
      {text}
    </button>
  );
}

const s = stylex.create({
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: space["--space-6"],
    width: size["--control-md"],
    height: size["--control-md"],
    padding: 0,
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
    boxShadow: {
      default: `0 0 0 0.5px ${color["--ring-btn"]}, ${shadow["--shadow-panel"]}`,
      ":hover": `0 0 0 0.5px ${color["--ring-btn-hover"]}, ${shadow["--shadow-panel"]}`,
    },
    cursor: { default: "pointer", ":disabled": "default" },
    opacity: { default: null, ":disabled": 0.5 },
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  pill: {
    width: "auto",
    paddingInlineStart: space["--space-8"],
    paddingInlineEnd: space["--space-10"],
    color: { default: color["--text-3"], ":hover:not(:disabled)": color["--text-2"] },
  },
  icon: { width: size["--icon-sm"], height: size["--icon-sm"], flex: "none" },
});
