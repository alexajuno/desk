import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { join } from "./Button";
import { color, motion, radius, shadow, size } from "./tokens.stylex";

export type ToggleOption<T> = { value: T; label: string; icon: ReactNode };

export type ToggleProps<T> = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "children" | "value" | "onChange"> & {
  options: readonly [ToggleOption<T>, ToggleOption<T>];
  value: T;
  onChange: (value: T) => void;
  keys?: string;
  xstyle?: stylex.StyleXStyles;
};

export function Toggle<T>({ options, value, onChange, keys, title, className, xstyle, ...rest }: ToggleProps<T>) {
  const at = options[1].value === value ? 1 : 0, now = options[at], next = options[1 - at];
  const p = stylex.props(styles.track, xstyle);
  return (
    <button data-ui="toggle" type="button" role="switch" aria-checked={at === 1} aria-label={`${now.label}, switch to ${next.label}`}
      title={title ?? `${now.label}, switch to ${next.label}${keys ? `  ${keys}` : ""}`} {...rest}
      className={join(p.className, className)} style={p.style} onClick={() => onChange(next.value)}>
      <span {...stylex.props(styles.knob, at === 1 && styles.knobOn)} />
      {options.map((o, i) => <span key={o.label} {...stylex.props(styles.icon, i === at && styles.iconOn)}>{o.icon}</span>)}
    </button>
  );
}

const styles = stylex.create({
  track: {
    position: "relative",
    display: "inline-grid",
    gridTemplateColumns: "1fr 1fr",
    flexShrink: 0,
    boxSizing: "border-box",
    width: "56px",
    height: size["--control-sm"],
    padding: "2px",
    borderWidth: 0,
    borderRadius: radius["--radius-pill"],
    backgroundColor: "transparent",
    boxShadow: { default: `inset 0 0 0 1px ${color["--border-2"]}`, ":hover": `inset 0 0 0 1px ${color["--border-3"]}` },
    cursor: "pointer",
    transitionProperty: "box-shadow",
    transitionDuration: motion["--duration-quick"],
  },
  knob: {
    position: "absolute",
    top: "2px",
    bottom: "2px",
    left: "2px",
    width: "calc(50% - 2px)",
    borderRadius: radius["--radius-pill"],
    backgroundColor: color["--slider-on"],
    boxShadow: `0 0 0 0.5px ${color["--ring-btn"]}, ${shadow["--shadow-panel"]}`,
    transitionProperty: "transform",
    transitionDuration: motion["--duration-move"],
    transitionTimingFunction: motion["--ease-glide"],
    "@media (prefers-reduced-motion: reduce)": { transitionDuration: "0s" },
  },
  knobOn: { transform: "translateX(100%)" },
  icon: {
    position: "relative",
    display: "grid",
    placeItems: "center",
    color: color["--text-3"],
    transitionProperty: "color",
    transitionDuration: motion["--duration-quick"],
  },
  iconOn: { color: color["--text-1"] },
});
