import { Fragment, type ReactNode } from "react";
import { fenced } from "../lib/fences";
import { linksIn } from "../lib/markdown";
import { CodeBlock } from "../ui/CodeBlock";
import { RefChip, refsIn } from "./refs";

function linked(text: string, key: number): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const l of linksIn(text)) {
    parts.push(text.slice(at, l.start));
    parts.push(<a key={`${key}-${l.start}`} href={l.href} {...(l.outside && { target: "_blank", rel: "noreferrer" })}>{text.slice(l.start, l.end)}</a>);
    at = l.end;
  }
  parts.push(text.slice(at));
  return parts;
}

function named(text: string, key: number, opener?: string | null): ReactNode[] {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const { at, ref } of refsIn(text, opener)) {
    const chip = <RefChip text={ref.text} />;
    parts.push(...linked(text.slice(from, at), key + from));
    parts.push(ref.kind === "issue" ? <a key={`${key}-ref-${at}`} href={`/issue/${ref.text}`}>{chip}</a> : <Fragment key={`${key}-ref-${at}`}>{chip}</Fragment>);
    from = at + ref.text.length;
  }
  return [...parts, ...linked(text.slice(from), key + from)];
}

function inLine(text: string, opener?: string | null) {
  return text.split(/(`[^`\n]+`)/g).flatMap((p, i): ReactNode[] => (i % 2 ? [<code key={i}>{p.slice(1, -1)}</code>] : named(p, i * 10_000, i ? null : opener)));
}

export function inMessage(text: string, opener?: string | null) {
  return fenced(text).map((part, n) => ("code" in part ? <CodeBlock key={n} code={part.code} /> : <Fragment key={n}>{inLine(part.text, n ? null : opener)}</Fragment>));
}
