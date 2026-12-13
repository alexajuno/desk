import * as stylex from "@stylexjs/stylex";
import type { MouseEvent, ReactNode } from "react";
import { color, motion, space, type } from "./tokens.stylex";

export function CardRow({ divided, onClick, children }: { divided?: boolean; onClick?: (e: MouseEvent<HTMLButtonElement>) => void; children: ReactNode }) {
  if (!onClick) return <div {...stylex.props(s.row, divided && s.divided)}>{children}</div>;
  return <button data-ui="card-row" type="button" onClick={onClick} {...stylex.props(s.row, s.button, divided && s.divided)}>{children}</button>;
}

const s = stylex.create({
  row: {
    display: "block",
    width: "100%",
    height: "auto",
    paddingBlock: 7,
    paddingInline: space["--space-12"],
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: 0,
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    textAlign: "left",
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-regular"],
    lineHeight: "19px",
    color: color["--text-1"],
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },
  button: {
    alignItems: "center",
    gap: space["--space-6"],
    backgroundColor: { default: "transparent", ":hover:not(:disabled)": color["--bg-hover"] },
    backgroundPosition: { default: "0 0", ":hover:not(:disabled)": "initial" },
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  divided: { borderTopWidth: "0.5px", borderTopStyle: "solid", borderTopColor: color["--border-1"] },
});
