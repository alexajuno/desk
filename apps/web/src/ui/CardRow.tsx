import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { color, motion, space, type } from "./tokens.stylex";

export function CardRow({ divided, onClick, children }: { divided?: boolean; onClick?: () => void; children: ReactNode }) {
  if (!onClick) return <div {...stylex.props(s.row, divided && s.divided)}>{children}</div>;
  return (
    <div role="button" tabIndex={0} {...stylex.props(s.row, s.button, divided && s.divided)}
      onClick={(e) => { if (!(e.target as Element).closest("a, button") && getSelection()?.isCollapsed !== false) onClick(); }}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onClick(); } }}>
      {children}
    </div>
  );
}

const s = stylex.create({
  row: {
    display: "block",
    width: "100%",
    boxSizing: "border-box",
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
    overflowWrap: "anywhere",
  },
  button: {
    backgroundColor: { default: "transparent", ":hover": color["--bg-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
    outlineStyle: { default: null, ":focus-visible": "solid" },
    outlineWidth: { default: null, ":focus-visible": 1 },
    outlineColor: { default: null, ":focus-visible": color["--accent"] },
    outlineOffset: { default: null, ":focus-visible": -1 },
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  divided: { borderTopWidth: "0.5px", borderTopStyle: "solid", borderTopColor: color["--border-1"] },
});
