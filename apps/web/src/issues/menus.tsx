// A chat's menus: status and priority pickers, who a wait is on, and the folder picker. Each opens desk's one menu (ui/menu.tsx).
import { CLOSED, STATES, nameOf, type Field, type State } from "../lib/desk";
import { GLYPH, fieldIcon } from "../ui/icons";
import { issues } from "../store/issues";
import { openMenu, type MenuOptions } from "../ui/menu";
import { setField } from "./actions";

type Where = Pick<MenuOptions, "anchor" | "x" | "y" | "onClose" | "center" | "icon">;

export function fieldMenu(slug: string, field: Field, current: string, where: Where) {
  valueMenu(field, current, where, (v) => {
    if (v === current && v !== "waiting") return;
    // The page may redraw its anchor, so the next menu opens where this one was.
    const box = where.anchor?.getBoundingClientRect(), at = box ? { x: box.left, y: box.bottom + 4 } : where;
    if (v !== current) void setField(slug, field, v);
    if (field === "state" && v === "waiting") waitingMenu(issues.bySlug.get(slug)?.waiting_on ?? "", at, (who) => setField(slug, "waiting_on", who)); // a wait says on whom
  });
}

// Who or what a waiting issue waits on, typed in any language; Enter saves it, an empty one clears it.
export function waitingMenu(current: string, where: Where, set: (who: string) => unknown) {
  openMenu({
    ...where, filter: "input", className: "folders", query: current, placeholder: "Waiting on whom, for what…",
    items: () => [], empty: "Enter saves it, such as QA on #570",
    onEnter: (typed) => set(typed.trim()),
  });
}

// Linear numbers priority 0 for none, then 1 urgent to 4 low; statuses count from 1. Landing is not offered: only
// Approve sets it.
export function valueMenu(field: Field, current: string, where: Where, choose: (v: string) => unknown) {
  const values: string[] = field === "priority" ? ["none", "urgent", "high", "medium", "low"]
    : STATES.filter((s) => s !== "landing");
  const num = (v: string) => values.indexOf(v) + (field === "priority" ? 0 : 1);
  openMenu({
    ...where, filter: "keys", kbd: field === "state" ? "S" : field === "priority" ? "P" : undefined,
    placeholder: `Change ${field === "state" ? "status" : field}…`,
    items: (q) => values.filter((v) => nameOf(field, v).toLowerCase().includes(q.toLowerCase())).map((v) => ({
      icon: fieldIcon(field, v), label: nameOf(field, v),
      hint: num(v), num: num(v), current: v === current, run: () => choose(v),
    })),
  });
}

export function folderMenu(current: string, anchor: Element, set: (folder: string) => unknown, onClose?: () => void) {
  openMenu({
    anchor, onClose, filter: "input", className: "folders", query: "~/", placeholder: "~/path", empty: "No folder matches",
    items: async (q) => ((await (await fetch(`/api/folders?q=${encodeURIComponent(fromHome(q))}`)).json()) as string[])
      .map((path) => ({ icon: GLYPH.folder, label: path, current: path === current, run: () => set(path) })),
    onTab: (item, setQuery, shown, typed) => {
      const path = fromHome(typed), inside = shown.filter((row) => slashed(row.label) !== path);
      const common = inside.length > 1 ? sharedStart(inside.map((row) => row.label)) : "";
      const next = inside.length === 1 ? inside[0] : inside.find((row) => row === item);
      if (common.length > path.length) setQuery(common);
      else if (next) setQuery(slashed(next.label));
    },
    onEnter: (typed) => set(fromHome(typed)),
  });
}

const fromHome = (typed: string) => (/^[~/]/.test(typed.trim()) ? typed.trim() : `~/${typed.trim()}`);
const slashed = (folder: string) => (folder.endsWith("/") ? folder : `${folder}/`);

const sharedStart = (texts: string[]) => texts.reduce((common, text) => {
  let n = 0;
  while (n < common.length && common[n] === text[n]) n++;
  return common.slice(0, n);
});

export const isClosed = (state: string) => CLOSED.includes(state as State);
