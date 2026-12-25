const UNIT: Record<string, number> = { k: 1e3, "nghìn": 1e3, "ngàn": 1e3, m: 1e6, tr: 1e6, "triệu": 1e6, "củ": 1e6 };
const AMOUNT = /(?:^|\s)(\d{1,4}(?:[.,]\d{1,3})?)\s?(k|m|tr|nghìn|ngàn|triệu|củ)(\d{1,3})?(?=$|[\s?])/iu;
const SMALLEST = 10_000;
const LEAD = /^\s*(?:can i (?:buy|get)|buy|mua)\s+(?:a |an |some |the )?/i;
const ASKS = /^\s*(?:can i|buy|mua)\b/i;
const NOT_THINGS = /\b(?:context|tokens?|window|rows?|users?|lines?|requests?|issue|chat|limit)\b/i;

export interface Buy { what: string; price: number | null }

export function amount(text: string): number | null {
  const m = AMOUNT.exec(` ${text.trim()}`);
  return m ? Math.round((Number(m[1].replace(",", ".")) + Number(`0.${m[3] ?? 0}`)) * UNIT[m[2].toLowerCase()]) : null;
}

const without = (text: string, m: RegExpExecArray) => `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
const clean = (text: string) => text.replace(LEAD, "").replace(/[\s?]+$/, "").replace(/\s+(?:for|at|giá)$/i, "").replace(/\s+/g, " ").trim();

export function readBuy(text: string): Buy {
  const m = AMOUNT.exec(text);
  return { what: clean(m ? without(text, m) : text), price: amount(text) };
}

export function asksToBuy(text: string): Buy | null {
  const { what, price } = readBuy(text);
  if (!what || price === null) return null;
  return ASKS.test(text) || (price >= SMALLEST && !NOT_THINGS.test(text)) ? { what, price } : null;
}

export function priced(v: number): string {
  const n = Math.abs(v), sign = v < 0 ? "−" : "";
  const trim = (x: number, d: number) => Number(x.toFixed(d)).toLocaleString("en-US");
  if (n >= 1e9) return `${sign}${trim(n / 1e9, n >= 1e10 ? 0 : 1)}B`;
  if (n >= 999_500) return `${sign}${trim(n / 1e6, n >= 1e8 ? 0 : 1)}M`;
  return `${sign}${trim(n / 1e3, 0)}k`;
}
