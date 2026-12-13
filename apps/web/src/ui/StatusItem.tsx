import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { sx } from "./sx";
import { color, motion, part, space, type } from "./tokens.stylex";

export type StatusTone = "warning" | "danger" | null | undefined;

export function StatusItem({ hook, title, children, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "style"> & { hook?: string }) {
  if (!rest.onClick) return <span {...sx(hook, s.item)} title={title}>{children}</span>;
  return <button type="button" {...rest} title={title} {...sx(hook, s.item, s.button)}>{children}</button>;
}

export function StatusName({ children }: { children: ReactNode }) {
  return <span {...stylex.props(s.name)}>{children}</span>;
}

export function StatusText({ tone, children }: { tone?: StatusTone; children: ReactNode }) {
  return <span {...stylex.props(s.text, tone === "warning" && s.warning, tone === "danger" && s.danger)}>{children}</span>;
}

export function StatusWord({ children }: { children: ReactNode }) {
  return <span {...stylex.props(s.word)}>{children}</span>;
}

const s = stylex.create({
  item: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-10"],
    boxSizing: "border-box",
    height: 24,
    marginLeft: space["--space-6"],
    paddingBlock: 0,
    paddingInline: 9,
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--status-item-edge"],
    borderRadius: part["--status-item-radius"],
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    fontFamily: "inherit",
    fontSize: type["--font-size-xs"],
    fontStyle: "inherit",
    fontWeight: "inherit",
    lineHeight: "inherit",
    fontVariantNumeric: "tabular-nums",
    color: color["--text-3"],
    whiteSpace: "nowrap",
    cursor: "default",
  },
  button: {
    backgroundColor: { default: "transparent", ":hover": color["--bg-icon-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
  },
  name: { fontWeight: type["--weight-medium"], color: color["--text-2"] },
  text: { display: "flex", alignItems: "center", gap: 5 },
  warning: { color: color["--warning"] },
  danger: { color: color["--danger"] },
  word: { color: color["--text-4"] },
});
