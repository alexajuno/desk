import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, Ref } from "react";
import { Button } from "./Button";
import { color, motion, radius, shadow, space, type } from "./tokens.stylex";

export function SettingCard({ children }: { children: ReactNode }) {
  return <ul {...stylex.props(s.card)}>{children}</ul>;
}

export function SettingRow({ id, title, about, flat, wrap, children }: {
  id: string; title: ReactNode; about?: ReactNode; flat?: boolean; wrap?: boolean; children: ReactNode;
}) {
  return (
    <li {...stylex.props(s.row, flat && s.flat, wrap && s.wrap)}>
      <div {...stylex.props(s.text, wrap && s.textWrap)}>
        <label htmlFor={id} {...stylex.props(s.label)}>{title}</label>
        {about && <span {...stylex.props(s.about)}>{about}</span>}
      </div>
      {children}
    </li>
  );
}

export function SettingInput({ short, ref, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "style"> & {
  short?: boolean; ref?: Ref<HTMLInputElement>;
}) {
  return <input ref={ref} {...rest} {...stylex.props(s.input, short && s.short)} />;
}

export function SettingPick({ menu, children, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "style"> & { menu?: boolean }) {
  return (
    <Button type="button" {...rest} xstyle={s.pick}>
      {children}
      {menu && (
        <svg {...stylex.props(s.chevron)} viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.5 6.5L8 10l3.5-3.5" />
        </svg>
      )}
    </Button>
  );
}

const s = stylex.create({
  card: {
    marginTop: space["--space-16"],
    marginInline: 0,
    marginBottom: 0,
    padding: 0,
    listStyle: "none",
    backgroundColor: color["--bg-card"],
    borderRadius: radius["--radius-card"],
    boxShadow: shadow["--shadow-card"],
  },
  row: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    gap: space["--space-12"],
    minHeight: 60,
    boxSizing: "border-box",
    padding: space["--space-16"],
    "::before": {
      content: { default: null, ":not(:first-child)": "\"\"" } as unknown as string,
      position: "absolute",
      top: 0,
      left: space["--space-16"],
      right: space["--space-16"],
      borderTopWidth: "0.5px",
      borderTopStyle: "solid",
      borderTopColor: color["--hairline"],
    },
  },
  flat: {
    minHeight: 57,
    paddingBlock: space["--space-12"],
    paddingInline: 0,
    "::before": {
      left: 0,
      right: 0,
      borderTopWidth: 1,
      borderTopColor: color["--border-1"],
    },
  },
  wrap: { flexWrap: "wrap", alignItems: "flex-start", rowGap: space["--space-8"] },
  text: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 },
  textWrap: { flexBasis: 0 },
  label: { fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], color: color["--text-1"] },
  about: { fontSize: type["--font-size-xs"], lineHeight: "normal", color: color["--text-3"] },
  input: {
    flex: "none",
    width: 200,
    height: 32,
    boxSizing: "border-box",
    paddingBlock: space["--space-6"],
    paddingInline: space["--space-12"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: { default: color["--border-field"], ":hover": color["--border-field-hover"] },
    borderRadius: radius["--radius-field"],
    backgroundColor: color["--bg-card"],
    color: color["--text-1"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: 400,
    fontStyle: "normal",
    lineHeight: "normal",
    transitionProperty: "border",
    transitionDuration: motion["--duration-state"],
    outlineStyle: { default: null, ":focus": "solid" },
    outlineWidth: { default: null, ":focus": 1 },
    outlineColor: { default: null, ":focus": color["--btn-primary"] },
    outlineOffset: { default: null, ":focus": -1 },
  },
  short: { width: { default: 120, "@media (max-width: 769px)": 80 }, textAlign: "right" },
  pick: {
    justifyContent: "normal",
    height: 30,
    paddingLeft: space["--space-10"],
    paddingRight: space["--space-8"],
    borderRadius: radius["--radius-control"],
    fontSize: type["--font-size-sm"],
    color: color["--text-1"],
    boxShadow: shadow["--shadow-card"],
  },
  chevron: { color: color["--text-3"] },
});
