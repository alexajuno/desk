import * as stylex from "@stylexjs/stylex";
import type { HTMLAttributes, ReactNode, Ref } from "react";
import { media } from "./media.stylex";
import { join, sx } from "./sx";
import { color, motion, part, shadow, size, type } from "./tokens.stylex";

type DivProps = Omit<HTMLAttributes<HTMLDivElement>, "className" | "style">;

export function ComposerFrame({ hook, inInbox, inline, live, ref, ...rest }: DivProps & { hook?: string; inInbox?: boolean; inline?: boolean; live?: boolean; ref?: Ref<HTMLDivElement> }) {
  return <div ref={ref} {...rest} {...sx(join("composer", hook), s.box, inInbox && s.inbox, inline && s.inline, live && s.live)} />;
}

export function ComposerText({ children, ...rest }: Omit<DivProps, "className" | "style">) {
  return <div {...rest} {...stylex.props(s.text)}>{children}</div>;
}

export function ComposerFoot({ children }: { children: ReactNode }) {
  return <div onMouseDown={(e) => e.preventDefault()} {...stylex.props(s.foot)}>{children}</div>;
}

export function ComposerSpacer() {
  return <span {...stylex.props(s.spacer)} />;
}

export const composerArea = stylex.create({
  area: {
    position: "relative",
    display: "block",
    width: "100%",
    minHeight: 21,
    maxHeight: 240,
    boxSizing: "border-box",
    padding: 0,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    outlineWidth: 0,
    outlineStyle: "none",
    outlineColor: "currentcolor",
    resize: "none",
    fieldSizing: "content",
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    fontFamily: type["--font"],
    fontSize: type["--font-size-md"],
    fontWeight: type["--weight-regular"],
    lineHeight: "21px",
    color: color["--text-1"],
    "::placeholder": { color: color["--text-4"] },
  },
});

const s = stylex.create({
  box: {
    position: "relative",
    zIndex: { default: 1, ":has(.strip-pop)": 3 },
    flex: "none",
    boxSizing: "border-box",
    width: { default: `min(${size["--column"]}, calc(100% - 48px))`, [media.phone]: "calc(100% - 16px)" },
    marginTop: 0,
    marginInline: "auto",
    marginBottom: { default: 16, [media.phone]: 8 },
    paddingTop: 10,
    paddingRight: 8,
    paddingBottom: 6,
    paddingLeft: 12,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: color["--composer-border"], ":focus-within": color["--composer-focus"] },
    borderRadius: part["--composer-radius"],
    backgroundColor: color["--composer-bg"],
    boxShadow: { default: null, ":focus-within": shadow["--composer-ring"] },
    transitionProperty: "border-color, box-shadow",
    transitionDuration: motion["--duration-state"],
  },
  live: {
    borderColor: { default: color["--danger"], ":focus-within": color["--danger"] },
    boxShadow: { default: `0 0 0 3px color-mix(in srgb, ${color["--danger"]} 22%, transparent)`, ":focus-within": `0 0 0 3px color-mix(in srgb, ${color["--danger"]} 22%, transparent)` },
    transitionDuration: "0.3s",
    transitionTimingFunction: "cubic-bezier(0.4, 0, 0.2, 1)",
  },
  inbox: { marginBottom: 30 },
  inline: { width: "auto", marginTop: 0, marginInline: 0, marginBottom: 0 },
  text: { position: "relative" },
  foot: { display: "flex", alignItems: "center", gap: 6, marginTop: 6 },
  spacer: { flex: 1 },
});
