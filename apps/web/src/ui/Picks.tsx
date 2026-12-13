import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { sx } from "./sx";
import { color, radius, shadow, type } from "./tokens.stylex";

export function PickList({ children }: { children: ReactNode }) {
  return <div role="listbox" {...stylex.props(s.list)}>{children}</div>;
}

export function PickHead({ children }: { children: ReactNode }) {
  return <div {...stylex.props(s.head)}>{children}</div>;
}

export function PickRow({ on, issue, hook, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className"> & { on: boolean; issue?: boolean; hook?: string }) {
  return <button type="button" role="option" aria-selected={on} {...rest} {...sx(hook, s.row, issue && s.issue, on && s.on)} />;
}

export function PickLabel({ only, children }: { only?: boolean; children: ReactNode }) {
  return <span {...stylex.props(s.label, only && s.labelOnly)}>{children}</span>;
}

export function PickHint({ children }: { children: ReactNode }) {
  return <span {...stylex.props(s.cut, s.hint)}>{children}</span>;
}

export function PickId({ children }: { children: ReactNode }) {
  return <span {...stylex.props(s.id)}>{children}</span>;
}

export function PickTitle({ children }: { children: ReactNode }) {
  return <span {...stylex.props(s.cut, s.title)}>{children}</span>;
}

const rise = stylex.keyframes({ from: { opacity: 0, transform: "translateY(4px)" }, to: { opacity: 1, transform: "none" } });

const s = stylex.create({
  list: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: "calc(100% + 6px)",
    zIndex: 2,
    maxHeight: 280,
    overflow: "auto",
    padding: 4,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--border-pop"],
    borderRadius: radius["--radius-card"],
    backgroundColor: color["--bg-pop"],
    boxShadow: shadow["--shadow-pop"],
    animationName: rise,
    animationDuration: "0.12s",
    animationTimingFunction: "ease",
  },
  head: {
    boxSizing: "border-box",
    height: 28,
    paddingTop: 6,
    paddingInline: 8,
    paddingBottom: 0,
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    color: color["--text-3"],
  },
  row: {
    width: "100%",
    height: "auto",
    minHeight: 30,
    paddingBlock: 4,
    paddingInline: 8,
    justifyContent: "flex-start",
    gap: 10,
    borderRadius: radius["--radius-control"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-pop-on"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
  },
  issue: { gap: 8 },
  on: { backgroundColor: color["--bg-pop-on"], backgroundPosition: null },
  label: { flex: "none", fontFamily: type["--mono"], fontSize: "12.5px", fontWeight: type["--weight-medium"], color: color["--text-1"] },
  labelOnly: { flex: "0 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", direction: "rtl" },
  cut: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  hint: { fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], color: color["--text-3"] },
  id: { flex: "none", fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-regular"], color: color["--text-3"] },
  title: { fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-regular"], color: color["--text-1"] },
});
