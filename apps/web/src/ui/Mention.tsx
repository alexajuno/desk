import * as stylex from "@stylexjs/stylex";
import { color, radius } from "./tokens.stylex";

export function Mention({ children }: { children: string }) {
  return <span {...stylex.props(s.chip)}>{children}</span>;
}

const s = stylex.create({
  chip: {
    paddingBlock: 1.5,
    paddingInline: 4.5,
    borderWidth: 0.5,
    borderStyle: "solid",
    borderColor: color["--border-3"],
    borderRadius: radius["--radius-mark"],
    backgroundColor: color["--bg-hover"],
    color: color["--text-1"],
    cursor: "default",
  },
});
