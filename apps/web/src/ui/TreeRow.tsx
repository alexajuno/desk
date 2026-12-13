import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes } from "react";
import { sx } from "./sx";
import { color, motion, radius, size, space } from "./tokens.stylex";

export type TreeRowProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className"> & {
  on?: boolean;
  nested?: boolean;
  hook?: string;
  xstyle?: stylex.StyleXStyles;
};

export function TreeRow({ on, nested, hook, xstyle, ...rest }: TreeRowProps) {
  return <button type="button" data-ui="tree-row" {...rest} {...sx(hook, s.row, nested && s.nested, on && s.on, xstyle)} />;
}

const s = stylex.create({
  row: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-6"],
    width: "100%",
    minWidth: 0,
    height: size["--control-md"],
    paddingBlock: 0,
    paddingLeft: space["--space-6"],
    paddingRight: space["--space-8"],
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-control"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
    fontFamily: "inherit",
    fontSize: "inherit",
    fontWeight: "inherit",
    lineHeight: "inherit",
    color: color["--text-1"],
    textAlign: "left",
    whiteSpace: "nowrap",
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  nested: { borderTopLeftRadius: 0, borderBottomLeftRadius: 0 },
  on: { backgroundColor: color["--bg-active"], backgroundPosition: "initial" },
});
