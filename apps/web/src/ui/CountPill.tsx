import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { color, motion, radius, space, type } from "./tokens.stylex";

export type CountPillProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className" | "children"> & { count: number; children: ReactNode };

export function CountPill({ count, children, ...rest }: CountPillProps) {
  return (
    <button data-ui="count-pill" type="button" {...rest} {...stylex.props(s.pill)}>
      <span {...stylex.props(s.count)}>{count}</span>{children}
    </button>
  );
}

const s = stylex.create({
  pill: {
    flex: "none",
    display: "inline-flex",
    alignItems: "center",
    gap: space["--space-6"],
    height: 26,
    paddingTop: 0,
    paddingRight: space["--space-10"],
    paddingBottom: 0,
    paddingLeft: space["--space-6"],
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-pill"],
    backgroundColor: { default: color["--btn-primary"], ":hover": color["--btn-primary-hover"] },
    color: color["--btn-primary-text"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    whiteSpace: "nowrap",
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  count: {
    display: "inline-grid",
    placeItems: "center",
    minWidth: 16,
    height: 16,
    paddingBlock: 0,
    paddingInline: space["--space-4"],
    borderRadius: radius["--radius-pill"],
    backgroundColor: color["--on-accent"],
    color: color["--accent"],
    fontFamily: type["--font"],
    fontSize: 10,
    fontWeight: type["--weight-semibold"],
    lineHeight: "normal",
  },
});
