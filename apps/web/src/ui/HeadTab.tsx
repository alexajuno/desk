import * as stylex from "@stylexjs/stylex";
import { cloneElement, type ButtonHTMLAttributes, type ReactElement } from "react";
import { sx } from "./sx";
import { color, radius } from "./tokens.stylex";

export function HeadTab({ on, icon, hook, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className" | "children"> & { on: boolean; icon: ReactElement<{ className?: string }>; hook?: string }) {
  return (
    <button type="button" role="tab" aria-selected={on} {...rest} {...sx(hook, s.tab, on && s.on)}>
      {cloneElement(icon, sx(icon.props.className, s.icon))}
    </button>
  );
}

const s = stylex.create({
  tab: {
    flex: "none",
    width: 28,
    height: 28,
    padding: 0,
    justifyContent: "center",
    borderRadius: radius["--radius-control"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-icon-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
    color: { default: color["--text-3"], ":hover": color["--text-1"] },
  },
  on: { backgroundColor: color["--bg-active"], backgroundPosition: null, color: color["--text-1"] },
  icon: { width: 16, height: 16 },
});
