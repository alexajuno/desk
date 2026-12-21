import * as stylex from "@stylexjs/stylex";
import { forwardRef, type InputHTMLAttributes } from "react";
import { color, radius, space, type } from "./tokens.stylex";

export type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className" | "style"> & { password?: boolean; terminal?: boolean; xstyle?: stylex.StyleXStyles };

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField({ password, terminal, xstyle, ...rest }, ref) {
  return <input ref={ref} type={password ? "password" : "text"} autoComplete={password ? "one-time-code" : undefined} {...rest} {...stylex.props(s.field, terminal && s.terminal, xstyle)} />;
});

const s = stylex.create({
  field: {
    boxSizing: "border-box",
    width: "100%",
    height: 32,
    paddingBlock: 0,
    paddingInline: space["--space-10"],
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: color["--border-3"], ":focus": color["--accent"] },
    borderRadius: radius["--radius-field"],
    backgroundColor: color["--bg-raised"],
    color: color["--text-1"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    outlineStyle: { default: null, ":focus": "none" },
    outlineWidth: { default: null, ":focus": "medium" },
    outlineColor: { default: null, ":focus": "currentcolor" },
    "::placeholder": { color: color["--text-3"] },
  },
  terminal: {
    height: 24,
    paddingInline: 0,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: 0,
    backgroundColor: "transparent",
    fontFamily: "inherit",
    fontSize: "inherit",
    fontWeight: "inherit",
    caretColor: { default: null, ":read-only": "transparent" },
    caretShape: "block",
    "::placeholder": { color: { default: color["--text-4"], ":focus:not(:read-only)": "transparent" } },
  },
});
