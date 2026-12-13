export type Part = { text: string } | { code: string; label: string };

const OPEN = /^```([^`]*)$/;
const CLOSE = /^```\s*$/;

export function fenced(text: string): Part[] {
  const parts: Part[] = [], lines = text.split("\n");
  let plain: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const open = OPEN.exec(lines[i]);
    if (!open) {
      plain.push(lines[i]);
      continue;
    }
    if (plain.length) parts.push({ text: plain.join("\n") });
    plain = [];
    let end = i + 1;
    while (end < lines.length && !CLOSE.test(lines[end])) end++;
    parts.push({ code: lines.slice(i + 1, end).join("\n"), label: open[1] });
    i = end;
  }
  if (plain.length || !parts.length) parts.push({ text: plain.join("\n") });
  return parts;
}

export const fence = (code: string, label = "") => `\`\`\`${label}\n${code}\n\`\`\``;
