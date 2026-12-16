import type { Item } from "../sessions/live";

const CALL = /\/(t-[0-9a-f]{6})\b/g;
const BODY = /"body"\s*:\s*"/;
const COMMAND = /"command"\s*:\s*"/;
const QUOTES = ["'\\''", "'\"'\"'"];
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f" };

function stringAt(text: string, from: number, inShell: boolean): string {
  let out = "";
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === '"') return out;
    if (inShell && c === "'") {
      const quote = QUOTES.find((q) => text.startsWith(q, i));
      if (quote) i += quote.length - 1;
      else if (QUOTES.some((q) => q.startsWith(text.slice(i)))) return out;
      out += c;
    } else if (c === "\\") {
      const next = text[++i];
      if (next === undefined) return out;
      if (next !== "u") out += ESCAPES[next] ?? next;
      else {
        const code = text.slice(i + 1, i + 5);
        if (code.length < 4) return out;
        out += String.fromCharCode(parseInt(code, 16));
        i += 4;
      }
    } else out += c;
  }
  return out;
}

export function commandIn(input: string): string {
  const m = COMMAND.exec(input);
  return m ? stringAt(input, m.index + m[0].length, false) : "";
}

export function answersIn(command: string): Map<string, string> {
  const calls = command.includes("/comments") ? [...command.matchAll(CALL)] : [];
  return new Map(calls.map((call, n) => {
    const part = command.slice(call.index, calls[n + 1]?.index), body = BODY.exec(part);
    return [call[1], body ? stringAt(part, body.index + body[0].length, true) : ""];
  }));
}

export const refused = (result: Item | undefined) => Boolean(result && (result.error || /"detail"\s*:\s*"/.test(result.text ?? "")));
