import * as stylex from "@stylexjs/stylex";
import type { InputHTMLAttributes, Ref } from "react";
import { color, radius, space, type } from "./tokens.stylex";

export type PanelSearchProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "style" | "type"> & { ref?: Ref<HTMLInputElement> };

export function PanelSearch({ ref, ...rest }: PanelSearchProps) {
  return <input ref={ref} type="text" {...rest} {...stylex.props(s.input)} />;
}

const s = stylex.create({
  input: {
    display: "block",
    width: "100%",
    height: 44,
    boxSizing: "border-box",
    paddingBlock: space["--space-12"],
    paddingInline: 36,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: color["--border-3"], ":focus": color["--accent"] },
    borderRadius: radius["--radius-card"],
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-1"],
    outline: { default: "none", ":focus": `1px solid ${color["--accent"]}` },
    outlineOffset: { default: null, ":focus": -1 },
    "::placeholder": { color: color["--text-3"] },
  },
});
