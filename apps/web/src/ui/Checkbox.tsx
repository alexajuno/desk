import * as stylex from "@stylexjs/stylex";
import type { InputHTMLAttributes, Ref } from "react";
import { color } from "./tokens.stylex";

export type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "style" | "type"> & {
  xstyle?: stylex.StyleXStyles;
  ref?: Ref<HTMLInputElement>;
};

export function Checkbox({ xstyle, ...rest }: CheckboxProps) {
  return <input type="checkbox" data-ui="checkbox" {...rest} {...stylex.props(s.box, xstyle)} />;
}

const s = stylex.create({
  box: { accentColor: color["--accent"], cursor: "pointer" },
});
