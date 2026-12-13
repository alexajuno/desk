import * as stylex from "@stylexjs/stylex";
import type { InputHTMLAttributes, Ref } from "react";
import { color, space, type } from "./tokens.stylex";

export type CommandInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "style" | "type"> & {
  xstyle?: stylex.StyleXStyles;
  ref?: Ref<HTMLInputElement>;
};

export function CommandInput({ ref, xstyle, ...rest }: CommandInputProps) {
  return <input ref={ref} type="text" {...rest} {...stylex.props(s.input, xstyle)} />;
}

const s = stylex.create({
  input: {
    height: 24,
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: space["--space-2"],
    borderWidth: 0,
    borderStyle: "none",
    borderColor: { default: "currentcolor", ":focus": color["--accent"] },
    borderRadius: 0,
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: 400,
    lineHeight: "normal",
    color: color["--text-tip"],
    "::placeholder": { color: color["--text-cmd-hint"] },
  },
});
