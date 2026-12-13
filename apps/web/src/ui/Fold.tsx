import * as stylex from "@stylexjs/stylex";
import { cloneElement, createContext, useContext, type ButtonHTMLAttributes, type ReactNode } from "react";
import { CHEVRON } from "./icons";
import { color, motion, radius, type } from "./tokens.stylex";

const StepMood = createContext({ busy: false, error: false });

export function StepState({ busy = false, error = false, children }: { busy?: boolean; error?: boolean; children: ReactNode }) {
  const up = useContext(StepMood);
  return <StepMood.Provider value={{ busy: up.busy || busy, error: up.error || error }}>{children}</StepMood.Provider>;
}

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "className">;

export function FoldHead({ open, wide, children, ...rest }: ButtonProps & { open: boolean; wide?: boolean }) {
  return (
    <button type="button" {...rest} {...stylex.props(s.head, wide && s.wide)}>
      {children}
      {cloneElement(CHEVRON, stylex.props(s.chev, open && s.chevOpen))}
    </button>
  );
}

export function StepLine({ children, ...rest }: ButtonProps) {
  return <button type="button" {...rest} {...stylex.props(s.line, s.lineButton)}>{children}</button>;
}

export function StepBusy({ children }: { children: ReactNode }) {
  return <StepState busy><p {...stylex.props(s.line, s.busy)}>{children}</p></StepState>;
}

export function StepName({ peek, error, children }: { peek?: boolean; error?: boolean; children: ReactNode }) {
  const mood = useContext(StepMood);
  const tone = peek ? (error ? "failed" : "peek") : mood.error ? "failed" : "name";
  return <span {...stylex.props(s.name, mood.busy ? busyTones[tone] : tones[tone], mood.busy && s.shimmer)}>{children}</span>;
}

export function StepWhat({ children }: { children: ReactNode }) {
  return <span {...stylex.props(s.what)}>{children}</span>;
}

const MOVING = "@media (prefers-reduced-motion: no-preference)";

const shimmer = stylex.keyframes({ from: { backgroundPosition: "150% 0" }, to: { backgroundPosition: "-50% 0" } });

const s = stylex.create({
  head: {
    height: "auto",
    minHeight: 26,
    maxWidth: "100%",
    paddingBlock: 3,
    paddingInline: 6,
    gap: 4,
    borderRadius: radius["--radius-control"],
    backgroundColor: { default: "transparent", ":hover": color["--btn-ghost-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-regular"],
    lineHeight: "20px",
    color: { default: color["--text-3"], ":hover": color["--text-2"] },
    whiteSpace: "normal",
    textAlign: "left",
  },
  wide: { width: "100%" },
  chev: { flex: "none", transitionProperty: "transform", transitionDuration: motion["--duration-state"], transitionTimingFunction: "ease" },
  chevOpen: { transform: "rotate(90deg)" },
  line: {
    width: "100%",
    height: 24,
    justifyContent: "flex-start",
    gap: 8,
    margin: 0,
    paddingBlock: 0,
    paddingInline: 6,
    borderRadius: radius["--radius-control"],
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    color: color["--text-3"],
    display: "flex",
    alignItems: "center",
  },
  lineButton: {
    backgroundColor: { default: "transparent", ":hover": color["--btn-ghost-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
  },
  busy: { boxSizing: "border-box", borderWidth: "0.5px", borderStyle: "solid", borderColor: "transparent" },
  name: { flex: "none", fontWeight: type["--weight-medium"] },
  shimmer: {
    "--shimmer": { default: null, [MOVING]: color["--text-4"] },
    "--shimmer-band": { default: null, [MOVING]: color["--text-1"] },
    animationName: { default: null, [MOVING]: shimmer },
    animationDuration: { default: null, [MOVING]: "2s" },
    animationTimingFunction: { default: null, [MOVING]: "linear" },
    animationIterationCount: { default: null, [MOVING]: "infinite" },
    backgroundImage: { default: null, [MOVING]: "linear-gradient(90deg, var(--shimmer) 40%, var(--shimmer-band) 50%, var(--shimmer) 60%)" },
    backgroundPosition: { default: null, [MOVING]: "0 0" },
    backgroundSize: { default: null, [MOVING]: "200% 100%" },
    backgroundClip: { default: null, [MOVING]: "text" },
    WebkitBackgroundClip: { default: null, [MOVING]: "text" },
  },
  what: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
});

const tones = stylex.create({
  name: { color: color["--text-2"] },
  peek: { color: color["--text-3"] },
  failed: { color: color["--state-waiting"] },
});

const busyTones = stylex.create({
  name: { color: { default: color["--text-2"], [MOVING]: "transparent" } },
  peek: { color: { default: color["--text-3"], [MOVING]: "transparent" } },
  failed: { color: { default: color["--state-waiting"], [MOVING]: "transparent" } },
});
