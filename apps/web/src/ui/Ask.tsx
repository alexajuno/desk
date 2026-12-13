import * as stylex from "@stylexjs/stylex";
import type { InputHTMLAttributes } from "react";
import { color, radius, type } from "./tokens.stylex";

export function AskOption({ on, label, description, onClick }: { on: boolean; label: string; description?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} {...stylex.props(s.option, on && s.on)}>
      <span {...stylex.props(s.label)}>{label}</span>
      {description && <span {...stylex.props(s.desc)}>{description}</span>}
    </button>
  );
}

export function AskOther(props: Omit<InputHTMLAttributes<HTMLInputElement>, "style" | "className">) {
  return <input {...props} {...stylex.props(s.other)} />;
}

const s = stylex.create({
  option: {
    height: "auto",
    minHeight: 36,
    paddingBlock: 7,
    paddingInline: 12,
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 2,
    borderRadius: radius["--radius-field"],
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--border-2"],
    backgroundColor: { default: color["--bg-panel"], ":hover": color["--bg-hover"] },
    whiteSpace: "normal",
    textAlign: "left",
  },
  on: { borderColor: color["--accent"] },
  label: { fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "normal", color: color["--text-1"] },
  desc: { fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: 1.4, color: color["--text-3"] },
  other: {
    height: 34,
    paddingBlock: 0,
    paddingInline: 12,
    borderRadius: radius["--radius-field"],
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: color["--border-2"], ":focus": color["--border-3"] },
    backgroundColor: color["--bg-panel"],
    color: color["--text-1"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-regular"],
    fontStyle: "normal",
    lineHeight: "normal",
    outlineWidth: 0,
    outlineStyle: "none",
    outlineColor: "currentcolor",
  },
});
