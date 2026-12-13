import * as stylex from "@stylexjs/stylex";
import { CODE_COPY } from "../lib/markdown";
import { join } from "./Button";
import { color, radius, space, type } from "./tokens.stylex";

const styles = stylex.create({
  spaced: {
    marginTop: { default: space["--space-4"], ":first-child": 0 },
    marginBottom: { default: space["--space-4"], ":last-child": 0 },
  },
  box: {
    margin: 0,
    paddingBlock: space["--space-6"],
    paddingInline: space["--space-10"],
    borderRadius: radius["--radius-field"],
    backgroundColor: color["--code-bg"],
    color: color["--text-1"],
    fontFamily: type["--mono"],
    fontSize: type["--font-size-sm"],
    lineHeight: "20px",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },
  code: {
    padding: 0,
    margin: 0,
    borderWidth: 0,
    borderRadius: 0,
    backgroundColor: "transparent",
    color: "inherit",
    fontFamily: "inherit",
    fontSize: "inherit",
    lineHeight: "inherit",
  },
});

export const codeBoxClass = {
  pre: stylex.props(styles.box, styles.spaced).className ?? "",
  code: stylex.props(styles.code).className ?? "",
};

export function CodeBlock({ code, xstyle }: { code: string; xstyle?: stylex.StyleXStyles }) {
  const p = stylex.props(styles.spaced, xstyle);
  return (
    <div data-ui="code-block" className={join("code-block", p.className)} style={p.style}>
      <pre {...stylex.props(styles.box)}><code {...stylex.props(styles.code)}>{code}</code></pre>
      <div className="code-actions" dangerouslySetInnerHTML={{ __html: CODE_COPY }} />
    </div>
  );
}
