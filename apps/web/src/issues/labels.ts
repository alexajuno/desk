// A chat's labels, and an issue's (the server's labels.ts): their colours and their menu, Linear's label picker.
import { issues } from "../store/issues";
import type { Hue } from "../ui/Chip";
import { GLYPH } from "../ui/icons";
import { openMenu, type MenuItem, type MenuOptions } from "../ui/menu";
import { toast } from "luic";
import { setChat } from "../sessions/live";
import { setField, setFields } from "./actions";

const text = ([k, v]: [string, string]) => `${k}:${v}`;

// A label's colour, one of Linear's 8 label colours, picked by its text, so that a label is the
// same colour on every row and page. rein keeps no colour of its own for a label.
const HUES = 8;
export function hue(label: string): Hue {
  let h = 0;
  for (const c of label) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (h % HUES) as Hue;
}

// key:value as typed, or null.
function typedLabel(query: string): [string, string] | null {
  const m = /^\s*([^:\s]+)\s*:\s*(\S+)\s*$/.exec(query);
  return m ? [m[1].toLowerCase(), m[2]] : null;
}

// Every label some chat has, by how many have it, the most first: what the menu offers before anything is typed.
function inUse(): [string, string][] {
  const count = new Map<string, number>();
  for (const c of issues.chats.values()) for (const t of Object.entries(c.labels ?? {})) count.set(text(t), (count.get(text(t)) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).map(([t]) => t.split(/:(.*)/s).slice(0, 2) as [string, string]);
}

type Where = Pick<MenuOptions, "anchor" | "x" | "y" | "center" | "icon" | "onClose">;

// The menu, for a chat.
export function chatLabelMenu(session: string, where: Where) {
  picker(() => Object.entries(issues.chatOfSession.get(session)?.labels ?? {}), (k, v) => setChat(session, "label", `${k}:${v}`),
    (k) => setChat(session, "label", `${k}:`), where);
}

// The menu, for an issue or a list's selection, the labels every one of them has ticked.
export function labelMenu(slugs: string[], where: Where) {
  const labelsOf = (slug: string) => Object.entries(issues.bySlug.get(slug)?.labels ?? {});
  const change = (value: string) => (slugs.length === 1 ? setField(slugs[0], "label", value) : setFields(slugs, "label", value));
  picker(() => labelsOf(slugs[0]).filter(([k, v]) => slugs.every((slug) => issues.bySlug.get(slug)?.labels?.[k] === v)),
    (k, v) => change(`${k}:${v}`), (k) => change(`${k}:`), where);
}

// The same menu for labels not saved yet, as the new issue panel's.
export function draftLabelMenu(read: () => Record<string, string>, write: (labels: Record<string, string>) => void, where: Where) {
  picker(() => Object.entries(read()), (k, v) => write({ ...read(), [k]: v }),
    (k) => write(Object.fromEntries(Object.entries(read()).filter(([x]) => x !== k))), where);
}

// A filter on top, the labels it has ticked, each unticked to take it away, then the others in use; typing key:value
// offers to add it, as Linear offers to create the label typed. A key holds one value, so picking another value of a key
// it has replaces it.
function picker(now: () => [string, string][], set: (k: string, v: string) => unknown, unset: (k: string) => unknown, where: Where) {
  openMenu({
    ...where, className: "labels-menu", filter: "input", placeholder: "Add a label, as project:rein…",
    empty: "Type key:value to add a label",
    items: (query) => {
      const q = query.trim().toLowerCase(), typed = typedLabel(query), mine = now();
      const has = new Set(mine.map(text)), hit = (t: [string, string]) => !q || text(t).toLowerCase().includes(q);
      const items: MenuItem[] = [
        ...mine.filter(hit).map((t): MenuItem => ({ label: text(t), icon: GLYPH.label, checked: true, toggle: () => unset(t[0]), run: () => unset(t[0]) })),
        ...inUse().filter((t) => !has.has(text(t)) && hit(t)).slice(0, 30)
          .map((t): MenuItem => ({ label: text(t), icon: GLYPH.label, checked: false, toggle: () => set(...t), run: () => set(...t) })),
      ];
      if (typed && !items.some((i) => i.label === text(typed)))
        items.unshift({ label: `Add label “${text(typed)}”`, icon: GLYPH.plus, run: () => set(...typed) });
      return items;
    },
    onEnter: (typed) => {
      const label = typedLabel(typed);
      if (label) void set(...label);
      else if (typed.trim()) toast("A label is a key and a value, as project:rein");
    },
  });
}
