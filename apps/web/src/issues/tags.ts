// An issue's tags (the server's tags.ts): its chips on the issue, and their menu, Linear's label picker, as a chat's
// labels have it (sessions/labels.ts).
import { issues } from "../store/issues";
import { GLYPH } from "../ui/icons";
import { openMenu, type MenuItem, type MenuOptions } from "../ui/menu";
import { toast } from "../ui/toast";
import { setField, setFields } from "./actions";

const text = ([k, v]: [string, string]) => `${k}:${v}`;

// key:value as typed, or null.
function typedTag(query: string): [string, string] | null {
  const m = /^\s*([^:\s]+)\s*:\s*(\S+)\s*$/.exec(query);
  return m ? [m[1].toLowerCase(), m[2]] : null;
}

// Every tag some issue has, by how many have it, the most first: what the menu offers before anything is typed.
function inUse(): [string, string][] {
  const count = new Map<string, number>();
  for (const i of issues.bySlug.values()) for (const t of Object.entries(i.tags ?? {})) count.set(text(t), (count.get(text(t)) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).map(([t]) => t.split(/:(.*)/s).slice(0, 2) as [string, string]);
}

// The menu, for an issue or a list's selection: a filter on top, the tags every one of them has ticked, each unticked
// to take it away, then the others in use; typing key:value offers to add it, as Linear offers to create the label
// typed. A key holds one value, so picking another value of a key an issue has replaces it.
export function tagMenu(slugs: string[], where: Pick<MenuOptions, "anchor" | "x" | "y" | "center" | "icon">) {
  const tagsOf = (slug: string) => Object.entries(issues.bySlug.get(slug)?.tags ?? {});
  const now = () => tagsOf(slugs[0]).filter(([k, v]) => slugs.every((slug) => issues.bySlug.get(slug)?.tags?.[k] === v));
  const change = (value: string) => (slugs.length === 1 ? setField(slugs[0], "tag", value) : setFields(slugs, "tag", value));
  const set = (k: string, v: string) => change(`${k}:${v}`);
  const unset = (k: string) => change(`${k}:`);
  openMenu({
    ...where, className: "labels-menu", filter: "input", placeholder: "Add a tag, as project:muse…",
    empty: "Type key:value to add a tag",
    items: (query) => {
      const q = query.trim().toLowerCase(), typed = typedTag(query), mine = now();
      const has = new Set(mine.map(text)), hit = (t: [string, string]) => !q || text(t).toLowerCase().includes(q);
      const items: MenuItem[] = [
        ...mine.filter(hit).map((t): MenuItem => ({ label: text(t), icon: GLYPH.label, checked: true, toggle: () => unset(t[0]), run: () => unset(t[0]) })),
        ...inUse().filter((t) => !has.has(text(t)) && hit(t)).slice(0, 30)
          .map((t): MenuItem => ({ label: text(t), icon: GLYPH.label, checked: false, toggle: () => set(...t), run: () => set(...t) })),
      ];
      if (typed && !items.some((i) => i.label === text(typed)))
        items.unshift({ label: `Add tag “${text(typed)}”`, icon: GLYPH.plus, run: () => set(...typed) });
      return items;
    },
    onEnter: (typed) => {
      const tag = typedTag(typed);
      if (tag) void set(...tag);
      else if (typed.trim()) toast("A tag is a key and a value, as project:muse");
    },
  });
}
