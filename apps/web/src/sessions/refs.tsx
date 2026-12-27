import { observer } from "mobx-react-lite";
import { cloneElement } from "react";
import * as stylex from "@stylexjs/stylex";
import { KEY } from "../lib/desk";
import { issues } from "../store/issues";
import { GLYPH, StateIcon } from "../ui/icons";
import { sx } from "../ui/sx";
import { color, radius } from "../ui/tokens.stylex";

export type RefKind = "issue" | "folder" | "file" | "agent";
export interface Ref { kind: RefKind; text: string; name: string; under: string }

const REF = new RegExp(`(?<!\\S)@(?:"[~/][^"\\n]*"|[~/][^\\s"]*|agent-[\\w:.-]*\\w)(?=\\s|$)|\\b${KEY}-\\d+\\b`, "g");

const LONG = 36;

export const mentionOf = (agent: string) => `@agent-${agent}`;
export const pathRef = (path: string) => (/\s/.test(path) ? `@"${path}"` : `@${path}`);

export function placeOf(path: string): { name: string; under: string } {
  const bare = path.replace(/(?<=.)\/$/, ""), cut = bare.lastIndexOf("/");
  return cut < 0 ? { name: bare, under: "" } : { name: bare.slice(cut + 1), under: bare.slice(0, cut) || "/" };
}

export function refOf(text: string): Ref | null {
  if (text.startsWith(`${KEY}-`)) return issues.slugOfId(text) ? { kind: "issue", text, name: text, under: "" } : null;
  if (!/^@"?[~/]/.test(text)) return { kind: "agent", text, name: text.replace(/^@(?:agent-)?/, ""), under: "" };
  const path = text.slice(1).replace(/^"|"$/g, "");
  return { kind: path.endsWith("/") ? "folder" : "file", text, ...placeOf(path) };
}

export function refsIn(text: string, opener?: string | null): { at: number; ref: Ref }[] {
  const first = opener && text.startsWith(`@${opener}`) && !/^\S/.test(text.slice(opener.length + 1)) ? [{ at: 0, ref: refOf(`@${opener}`)! }] : [];
  return [...first, ...[...text.matchAll(REF)].flatMap((m) => {
    const ref = refOf(m[0]);
    return ref ? [{ at: m.index, ref }] : [];
  })];
}

export const RefIcon = ({ kind, xstyle }: { kind: Exclude<RefKind, "issue">; xstyle?: stylex.StyleXStyles }) => cloneElement(GLYPH[kind], stylex.props(s.icon, xstyle));

export const RefChip = observer(function RefChip({ text }: { text: string }) {
  const ref = refOf(text);
  if (!ref) return text;
  if (ref.kind === "issue") {
    const issue = issues.bySlug.get(issues.slugOfId(text) ?? "");
    return (
      <span {...sx("ref-chip", s.chip)} title={issue?.title}>
        <span {...stylex.props(s.whole)}>
          {issue && <StateIcon state={issue.state} xstyle={s.mark} />}
          <span {...stylex.props(s.quiet)}>{text}</span>
        </span>
        {issue && <span {...stylex.props(s.after)}>{issue.title}</span>}
      </span>
    );
  }
  const near = placeOf(ref.under).name;
  return (
    <span {...sx("ref-chip", s.chip, near.length + ref.name.length > LONG ? s.breaks : s.whole)} title={ref.kind === "agent" ? undefined : text.slice(1).replace(/"/g, "")}>
      <RefIcon kind={ref.kind} xstyle={s.mark} />
      {near && near !== "~" && <span {...stylex.props(s.quiet)}>{near}/</span>}
      <span>{ref.name}</span>
    </span>
  );
});

const s = stylex.create({
  icon: { flex: "none", color: color["--text-3"] },
  mark: { marginRight: 4, verticalAlign: -2 },
  chip: {
    paddingTop: 1.5,
    paddingRight: 4.5,
    paddingBottom: 1.5,
    paddingLeft: 3,
    borderWidth: 0.5,
    borderStyle: "solid",
    borderColor: color["--border-3"],
    borderRadius: radius["--radius-mark"],
    backgroundColor: color["--bg-hover"],
    cursor: "default",
    color: color["--text-1"],
  },
  whole: { whiteSpace: "nowrap" },
  breaks: { overflowWrap: "anywhere" },
  quiet: { color: color["--text-3"] },
  after: { marginLeft: 4 },
});
