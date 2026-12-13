import * as stylex from "@stylexjs/stylex";

export const join = (...names: (string | undefined | null | false)[]) => names.filter(Boolean).join(" ") || undefined;

type Styles = stylex.StyleXStyles | null | undefined | false;

export function sx(hook: string | undefined | null | false, ...styles: Styles[]) {
  const p = stylex.props(...styles);
  return { className: join(hook, p.className), style: p.style };
}

export const cls = (...styles: Styles[]) => stylex.props(...styles).className ?? "";
