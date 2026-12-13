import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { media } from "./media.stylex";
import { color, motion, radius, shadow } from "./tokens.stylex";

export function ChatPill({ dot, title, closeIcon, onOpen, onDismiss }: { dot: ReactNode; title: string; closeIcon: ReactNode; onOpen: () => void; onDismiss: () => void }) {
  return (
    <span {...stylex.props(s.pill, stylex.defaultMarker())}>
      <button type="button" title="Back to the chat" onClick={onOpen} {...stylex.props(s.button, s.open)}>
        {dot}
        <span {...stylex.props(s.title)}>{title}</span>
      </button>
      <button type="button" title="Dismiss" onClick={onDismiss} {...stylex.props(s.button, s.dismiss)}>{closeIcon}</button>
    </span>
  );
}

const rise = stylex.keyframes({ from: { opacity: 0, transform: "translateY(4px)" }, to: { opacity: 1, transform: "none" } });

const s = stylex.create({
  pill: {
    display: "inline-flex",
    alignItems: "center",
    maxWidth: { default: 300, [media.phone]: "100%" },
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-2"],
    borderRadius: radius["--radius-pill"],
    backgroundColor: { default: color["--bg-pop"], ":hover": color["--bg-hover"] },
    boxShadow: { default: null, [media.phone]: shadow["--shadow-pop"] },
    pointerEvents: { default: null, [media.phone]: "auto" },
    animationName: rise,
    animationDuration: "0.18s",
    animationTimingFunction: "ease",
  },
  button: {
    minWidth: 0,
    height: 28,
    gap: 8,
    borderColor: "transparent",
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    color: { default: color["--text-2"], ":hover": color["--text-1"] },
  },
  open: { paddingBlock: 0, paddingRight: 4, paddingLeft: 10 },
  title: { overflow: "hidden", textOverflow: "ellipsis" },
  dismiss: {
    flex: "none",
    width: 24,
    padding: 0,
    justifyContent: "center",
    opacity: { default: 0, [stylex.when.ancestor(":hover")]: 1, [media.phone]: 1 },
    transitionProperty: "opacity",
    transitionDuration: motion["--duration-quick"],
    transitionTimingFunction: "ease",
    transitionDelay: "0s",
  },
});
