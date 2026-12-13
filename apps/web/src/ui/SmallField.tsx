import * as stylex from "@stylexjs/stylex";
import type { InputHTMLAttributes, Ref } from "react";
import { color, radius, space, type } from "./tokens.stylex";

export type SmallFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "style"> & { ref?: Ref<HTMLInputElement> };

export function SmallField(props: SmallFieldProps) {
  return <input data-ui="small-field" {...props} {...stylex.props(s.field)} />;
}

const s = stylex.create({
  field: {
    flex: 1,
    minWidth: 0,
    height: 28,
    paddingBlock: 0,
    paddingInline: space["--space-10"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: { default: color["--border-2"], ":focus": color["--border-3"] },
    borderRadius: radius["--radius-control"],
    backgroundColor: color["--bg-panel"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    color: color["--text-1"],
    outline: "none",
    "::placeholder": { color: color["--text-4"] },
  },
});
