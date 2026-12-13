import * as stylex from "@stylexjs/stylex";
import { cloneElement, isValidElement, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { cls, join } from "./sx";
import { color, motion, radius, space, type } from "./tokens.stylex";

export type FoldButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className"> & {
  open: boolean;
  caret: ReactNode;
  xstyle?: stylex.StyleXStyles;
};

export function FoldButton({ open, caret, xstyle, children, ...rest }: FoldButtonProps) {
  const turned = isValidElement<{ className?: string }>(caret)
    ? cloneElement(caret as ReactElement<{ className?: string }>, { className: join(caret.props.className, cls(s.caret, open && s.open)) })
    : caret;
  return <button data-ui="fold-button" type="button" {...rest} {...stylex.props(s.fold, xstyle)}>{turned}{children}</button>;
}

const s = stylex.create({
  fold: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-6"],
    height: 22,
    paddingTop: 0,
    paddingRight: space["--space-8"],
    paddingBottom: 0,
    paddingLeft: space["--space-6"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: "transparent",
    borderRadius: radius["--radius-control"],
    backgroundColor: { default: "transparent", ":hover": color["--btn-ghost-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: { default: color["--text-3"], ":hover": color["--text-2"] },
    whiteSpace: "nowrap",
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  caret: { flex: "none", transitionProperty: "transform", transitionDuration: motion["--duration-state"], transitionTimingFunction: "ease" },
  open: { transform: "rotate(90deg)" },
});
