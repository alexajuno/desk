// A chat's labels (the server's labels.ts): their menu, Linear's label picker.
import { synced } from "../store/synced";
import { GLYPH } from "../ui/icons";
import { openMenu, type MenuItem, type MenuOptions } from "../ui/menu";
import { toast } from "luic";
import { setChat } from "./live";

const text = ([k, v]: [string, string]) => `${k}:${v}`;

// key:value as typed, or null.
function typedLabel(query: string): [string, string] | null {
  const m = /^\s*([^:\s]+)\s*:\s*(\S+)\s*$/.exec(query);
  return m ? [m[1].toLowerCase(), m[2]] : null;
}

// Every label some chat has, by how many have it, the most first: what the menu offers before anything is typed.
function inUse(): [string, string][] {
  const count = new Map<string, number>();
  for (const c of synced.chats.values()) for (const t of Object.entries(c.labels ?? {})) count.set(text(t), (count.get(text(t)) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).map(([t]) => t.split(/:(.*)/s).slice(0, 2) as [string, string]);
}

type Where = Pick<MenuOptions, "anchor" | "x" | "y" | "center" | "icon" | "onClose">;

// The menu, for a chat.
export function chatLabelMenu(session: string, where: Where) {
  picker(() => Object.entries(synced.chatOfSession.get(session)?.labels ?? {}), (k, v) => setChat(session, "label", `${k}:${v}`),
    (k) => setChat(session, "label", `${k}:`), where);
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
