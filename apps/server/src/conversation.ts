import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import * as transcript from "./transcript.ts";
import { eachLine, eachLineInTurns, isAside, itemsOf, Standing, type Entry, type Item } from "./transcript.ts";

const FIRST = 512 * 1024;
const SAID = 16;
const FEW = 6;
const DEEP = 4 << 20;
const FAR = 200;
const PAGE = 500;
const HOLD = 4;
const IDLE = 10 * 60_000;

const once = (lists: Item[][]): Item[] => {
  const keys = new Set<string>();
  return lists.flat().filter((i) => !keys.has(i.key) && keys.add(i.key));
};

const says = (i: Item) => i.t === "you" || i.t === "text" || i.t === "came" || i.t === "mate";

function cutOf(items: Item[], need: number): number {
  let said = 0, at = items.length;
  while (at > 0 && said < need) if (says(items[--at])) said++;
  if (said < need) return 0;
  for (let n = at; n >= 0 && at - n < FAR; n--) if (items[n].opens) return n;
  for (let n = at - 1; n >= 0; n--) if (items[n].t === "text") return n + 1;
  return 0;
}

export interface End { items: Item[]; path: string | null; to: number; whole: boolean }

type Kept = [Entry, Item[]];

function parsed(line: Buffer): Kept | null {
  if (isAside(line)) return null;
  try {
    const e = JSON.parse(line.toString("utf8")) as Entry, items = itemsOf(e);
    return e.uuid || items.length ? [e, items] : null;
  } catch {
    return null;
  }
}

export function endOf(session: string): End {
  const path = transcript.pathOf(session);
  if (!path) return { items: [], path: null, to: 0, whole: true };
  const size = statSync(path).size;
  let kept: Kept[] = [], start = size, to = size;
  for (let back = FIRST; ; back *= 2) {
    const from = Math.max(0, start - back), more: Kept[] = [];
    let head = from ? -1 : 0;
    const ended = eachLine(path, from, start, (line) => {
      if (head < 0) return void (head = line.length + 1);
      const one = parsed(line);
      if (one) more.push(one);
    });
    if (start === size) to = ended;
    if (head >= 0) {
      kept = [...more, ...kept];
      start = from + head;
    }
    const standing = new Standing<Item[]>();
    for (const [e, items] of kept) standing.add(e, items);
    const items = once(standing.held);
    if (!start) return { items, path, to, whole: true };
    const cut = standing.lost ? 0 : cutOf(items, back < DEEP ? SAID : FEW);
    if (cut) return { items: items.slice(cut), path, to, whole: false };
  }
}

class Whole {
  readonly path: string;
  to = 0;
  items: Item[] = [];
  private standing = new Standing<Item[]>();
  private reading: Promise<void> = Promise.resolve();

  constructor(path: string) {
    this.path = path;
  }

  grow(): Promise<void> {
    return (this.reading = this.reading.then(() => this.readOn()));
  }

  private async readOn() {
    const from = this.to;
    this.to = await eachLineInTurns(this.path, from, statSync(this.path).size, (line) => {
      const one = parsed(line);
      if (one) this.standing.add(...one);
    });
    if (this.to !== from) this.items = once(this.standing.held);
  }
}

const held = new Map<string, { whole: Whole; drop: NodeJS.Timeout }>();

export async function wholeOf(session: string): Promise<Item[]> {
  const path = transcript.pathOf(session);
  if (!path) return [];
  const was = held.get(session);
  clearTimeout(was?.drop);
  held.delete(session);
  const whole = was?.whole.path === path && was.whole.to <= statSync(path).size ? was.whole : new Whole(path);
  held.set(session, { whole, drop: setTimeout(() => held.delete(session), IDLE).unref() });
  for (const [id, { drop }] of held) {
    if (held.size <= HOLD) break;
    clearTimeout(drop);
    held.delete(id);
  }
  await whole.grow();
  return whole.items;
}

const names = new WeakMap<Item, { last: Item; name: string }>();

function nameOf(page: Item[]): string {
  const known = names.get(page[0]), last = page[page.length - 1];
  if (known?.last === last) return known.name;
  const name = createHash("sha1").update(JSON.stringify(page)).digest("hex").slice(0, 16);
  names.set(page[0], { last, name });
  return name;
}

export interface Older { pages: string[]; items: Item[]; before: Item[] }

export function olderThan(end: Item[], whole: Item[]): Older | null {
  const at = whole.findIndex((i) => i.key === end[0]?.key);
  if (at < 0 || end.some((i, n) => whole[at + n]?.key !== i.key)) return null;
  const pages = Array.from({ length: Math.floor(at / PAGE) }, (_, n) => nameOf(whole.slice(n * PAGE, (n + 1) * PAGE)));
  return { pages, items: whole.slice(pages.length * PAGE, at), before: whole.slice(0, at) };
}

export async function pageOf(session: string, n: number, name: string): Promise<Item[] | null> {
  const whole = await wholeOf(session), page = whole.slice(n * PAGE, (n + 1) * PAGE);
  return page.length === PAGE && nameOf(page) === name ? page : null;
}
