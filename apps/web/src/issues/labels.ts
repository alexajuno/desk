// An issue's labels (the server's labels.ts), tags until 17 Nov: their colours and their menu, Linear's label picker,
// as a chat's labels have it (sessions/labels.ts).
import { issues } from "../store/issues";
import { GLYPH } from "../ui/icons";
import { openMenu, type MenuItem, type MenuOptions } from "../ui/menu";
import { toast } from "../ui/toast";
import { setField, setFields } from "./actions";

const text = ([k, v]: [string, string]) => `${k}:${v}`;

// A label's colour, one of Linear's 8 label colours (desk.css, .label-dot), picked by its text, so that a label is the
// same colour on every row and page. desk keeps no colour of its own for a label.
const HUES = 8;
export function hue(label: string): string {
  let h = 0;
  for (const c of label) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hue-${h % HUES}`;
}

// key:value as typed, or null.
function typedLabel(query: string): [string, string] | null {
  const m = /^\s*([^:\s]+)\s*:\s*(\S+)\s*$/.exec(query);
  return m ? [m[1].toLowerCase(), m[2]] : null;
}

// Every label some issue has, by how many have it, the most first: what the menu offers before anything is typed.
function inUse(): [string, string][] {
  const count = new Map<string, number>();
  for (const i of issues.bySlug.values()) for (const t of Object.entries(i.labels ?? {})) count.set(text(t), (count.get(text(t)) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).map(([t]) => t.split(/:(.*)/s).slice(0, 2) as [string, string]);
}

// The menu, for an issue or a list's selection: a filter on top, the labels every one of them has ticked, each unticked
// to take it away, then the others in use; typing key:value offers to add it, as Linear offers to create the label
// typed. A key holds one value, so picking another value of a key an issue has replaces it.
export function labelMenu(slugs: string[], where: Pick<MenuOptions, "anchor" | "x" | "y" | "center" | "icon">) {
  const labelsOf = (slug: string) => Object.entries(issues.bySlug.get(slug)?.labels ?? {});
  const now = () => labelsOf(slugs[0]).filter(([k, v]) => slugs.every((slug) => issues.bySlug.get(slug)?.labels?.[k] === v));
  const change = (value: string) => (slugs.length === 1 ? setField(slugs[0], "label", value) : setFields(slugs, "label", value));
  const set = (k: string, v: string) => change(`${k}:${v}`);
  const unset = (k: string) => change(`${k}:`);
  openMenu({
    ...where, className: "labels-menu", filter: "input", placeholder: "Add a label, as project:muse…",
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
      else if (typed.trim()) toast("A label is a key and a value, as project:muse");
    },
  });
}
