import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { sx } from "./sx";
import { color, motion, radius, space, type } from "./tokens.stylex";

export type PropButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "style" | "type"> & {
  hook?: string;
  tall?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

export function PropButton({ hook, tall, ...rest }: PropButtonProps) {
  return <button type="button" data-ui="prop" {...rest} {...sx(hook, s.prop, s.button, tall && s.tall)} />;
}

export function PropText({ wrap, children }: { wrap?: boolean; children: ReactNode }) {
  return <div {...stylex.props(s.prop, wrap && s.tall, wrap && s.wrap)}>{children}</div>;
}

const s = stylex.create({
  prop: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    width: "calc(100% + 16px)",
    height: 32,
    paddingBlock: 0,
    paddingInline: space["--space-8"],
    marginBlock: 0,
    marginInline: -8,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-control"],
    backgroundColor: "transparent",
    backgroundPosition: "0px 0px",
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    color: color["--text-1"],
    cursor: "default",
  },
  button: {
    whiteSpace: "nowrap",
    backgroundColor: { default: "transparent", ":hover": color["--bg-raised"] },
    backgroundPosition: { default: "0px 0px", ":hover": "initial" },
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  tall: { height: "auto", minHeight: 32 },
  wrap: { overflowWrap: "anywhere" },
});
