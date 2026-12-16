import { Fragment, type ReactNode } from "react";
import { fenced } from "../lib/fences";
import { linksIn } from "../lib/markdown";
import { CodeBlock } from "../ui/CodeBlock";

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

function inLine(text: string) {
  return text.split(/(`[^`\n]+`)/g).flatMap((p, i): ReactNode[] => (i % 2 ? [<code key={i}>{p.slice(1, -1)}</code>] : linked(p, i)));
}

export function inMessage(text: string) {
  return fenced(text).map((part, n) => ("code" in part ? <CodeBlock key={n} code={part.code} /> : <Fragment key={n}>{inLine(part.text)}</Fragment>));
}
