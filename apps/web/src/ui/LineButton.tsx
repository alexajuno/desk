import * as stylex from "@stylexjs/stylex";
import { cloneElement, isValidElement, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { cls, join } from "./sx";
import { color, motion, radius, space, type } from "./tokens.stylex";

export type LineButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "children"> & { icon: ReactNode; quote?: ReactNode; children: ReactNode };

export function LineButton({ icon, quote, className, children, ...rest }: LineButtonProps) {
  const glyph = isValidElement<{ className?: string }>(icon)
    ? cloneElement(icon as ReactElement<{ className?: string }>, { className: join(icon.props.className, cls(s.icon)) })
    : icon;
  const p = stylex.props(s.line);
  return (
    <button data-ui="line-button" type="button" {...rest} className={join(className, p.className)} style={p.style}>
      {glyph}
      <span {...stylex.props(s.words)}>{children}</span>
      {quote !== undefined && <span {...stylex.props(s.quote)}>{quote}</span>}
    </button>
  );
}

const s = stylex.create({
  line: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    width: "100%",
    height: 30,
    paddingBlock: 0,
    paddingInline: space["--space-10"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-1"],
    borderRadius: radius["--radius-control"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    color: { default: color["--text-3"], ":hover": color["--text-2"] },
    textAlign: "left",
    whiteSpace: "nowrap",
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  icon: { flex: "none", color: color["--accent"] },
  words: { flex: "none" },
  quote: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: color["--text-4"] },
});
