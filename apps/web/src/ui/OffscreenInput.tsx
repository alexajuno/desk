import * as stylex from "@stylexjs/stylex";
import type { InputHTMLAttributes } from "react";

export function OffscreenInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "style" | "type" | "tabIndex" | "aria-hidden">) {
  return <input {...props} type="text" tabIndex={-1} aria-hidden="true" {...stylex.props(s.input)} />;
}

const s = stylex.create({
  input: { position: "fixed", top: -100, left: 0, opacity: 0, pointerEvents: "none" },
});
