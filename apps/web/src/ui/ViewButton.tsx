import * as stylex from "@stylexjs/stylex";
import type { MouseEvent, ReactNode } from "react";
import { sx } from "./sx";
import { color, radius, shadow } from "./tokens.stylex";

export function ViewButton({ hook, title, onClick, children }: { hook: string; title: string; onClick: (e: MouseEvent<HTMLButtonElement>) => void; children: ReactNode }) {
  return <button {...sx(hook, s.button)} type="button" title={title} onClick={onClick}>{children}</button>;
}

const s = stylex.create({
  button: {
    position: "relative",
    width: 28,
    height: 28,
    padding: 0,
    justifyContent: "center",
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-pill"],
    backgroundColor: { default: color["--btn"], ":hover": color["--btn-hover"] },
    color: { default: color["--text-3"], ":hover": color["--text-2"] },
    boxShadow: {
      default: `0 0 0 0.5px ${color["--ring-btn"]}, ${shadow["--shadow-panel"]}`,
      ":hover": `0 0 0 0.5px ${color["--ring-btn-hover"]}, ${shadow["--shadow-panel"]}`,
    },
  },
});
