import { scoreWords } from "../search/fuzzy.ts";

export type Intent =
  | { kind: "send" | "clear" | "stop" | "back" }
  | { kind: "number"; num: number }
  | { kind: "name"; phrase: string; name: string; title: string | null };

export interface Named { label: string; also?: string }

const WAKE = new Set(["desk", "desks", "disk", "disc", "desc", "deck", "đét"]);
const FIRST = /^[^\p{L}\p{N}]*([\p{L}\p{M}]+)(?![\p{L}\p{M}\p{N}'’])(.*)$/su;

export function commandIn(said: string): string | null {
  const m = FIRST.exec(said.normalize("NFC"));
  return m && WAKE.has(m[1].toLowerCase()) ? m[2].replace(/^[^\p{L}\p{N}]+/u, "") : null;
}

const SAID: Record<string, "send" | "clear" | "stop" | "back"> = {
  send: "send", sent: "send", "send it": "send", "send that": "send", "send this": "send", "send message": "send", "send the message": "send",
  clear: "clear", "clear it": "clear", "clear that": "clear", "clear box": "clear", "clear the box": "clear",
  stop: "stop", "stop it": "stop", "stop listening": "stop", "stop dictating": "stop", "stop dictation": "stop",
  back: "back", "go back": "back",
};

const VERB = /^(?:open up|open|go to|goto|show me|show|switch to|take me to)\s+(.+)$/u;
const ID_WORDS = /^(?:the\s+)?(?:(?:desk|disk|deck|issue|chat|number|id)\s+)+/u;

const UNITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const TEENS = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

type Part = { digits: string; tens?: boolean } | "hundred" | "thousand" | "and";

function partOf(word: string): Part | null {
  if (/^\d+$/.test(word)) return { digits: word };
  if (word === "oh") return { digits: "0" };
  if (word === "hundred" || word === "thousand" || word === "and") return word;
  if (UNITS.includes(word)) return { digits: String(UNITS.indexOf(word)) };
  if (TEENS.includes(word)) return { digits: String(10 + TEENS.indexOf(word)) };
  if (TENS.includes(word)) return { digits: String(20 + 10 * TENS.indexOf(word)), tens: true };
  return null;
}

export function spokenNumber(words: string[]): number | null {
  const parts = words.map(partOf);
  if (!parts.length || parts.some((p) => !p)) return null;
  const said = parts as Part[];
  if (said.every((p) => typeof p === "string")) return null;
  const counted = said.some((p) => p === "hundred" || p === "thousand");
  let total = 0, run = 0, digits = "";
  for (let i = 0; i < said.length; i++) {
    const p = said[i];
    if (p === "and") continue;
    if (p === "hundred") run = (run || 1) * 100;
    else if (p === "thousand") { total += (run || 1) * 1000; run = 0; }
    else {
      const next = said[i + 1];
      const unit = p.tens && typeof next === "object" && /^[1-9]$/.test(next.digits) ? next.digits : "";
      const value = unit ? String(Number(p.digits) + Number(unit)) : p.digits;
      if (unit) i++;
      if (counted) run += Number(value);
      else digits += value;
    }
  }
  const num = counted ? total + run : Number(digits);
  return num > 0 && num < 1_000_000 ? num : null;
}

export function parse(command: string): Intent {
  const phrase = command.normalize("NFC").toLowerCase().replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/[^\p{L}\p{M}\p{N}'’]+/gu, " ").trim();
  if (Object.hasOwn(SAID, phrase)) return { kind: SAID[phrase] };
  const verb = VERB.exec(phrase);
  const name = verb ? verb[1] : phrase;
  const num = spokenNumber(name.replace(ID_WORDS, "").split(" "));
  if (num !== null) return { kind: "number", num };
  const title = verb ? name.replace(/^(?:(?:the|my|a)\s+)?(?:(?:chat|issue|session)\s+(?:about|on|for)\s+)?/u, "").replace(/\s+(?:chat|issue|session|page)$/u, "") : null;
  return { kind: "name", phrase, name, title };
}

const squash = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/đ/g, "d").replace(/[^\p{L}\p{N}]/gu, "");

export function exactAction<T extends Named>(actions: T[], phrase: string, name: string): T | undefined {
  const said = [phrase, name].map(squash).filter(Boolean);
  for (const lead of ["", "goto", "open"]) {
    const found = actions.find((a) => said.includes(squash(a.label)) || (lead && said.some((s) => squash(a.label) === lead + s)));
    if (found) return found;
  }
}

export function fuzzyAction<T extends Named>(actions: T[], name: string): T | undefined {
  if (squash(name).length < 3) return;
  const words = name.split(" ");
  let best: T | undefined, score = 0;
  for (const action of actions) {
    const known = `${action.label} ${action.also ?? ""}`.toLowerCase().split(/\s+/);
    const match = scoreWords(words, action.label, (w) => w.length > 2 && known.some((k) => k.startsWith(w)), false);
    if (match && match.score > score) { best = action; score = match.score; }
  }
  return best;
}
