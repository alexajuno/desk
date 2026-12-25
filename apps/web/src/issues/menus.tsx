// The issue menus (desk.js): status and priority pickers, who a wait is on, an issue's actions, and the parent and
// folder pickers. Each opens desk's one menu (ui/menu.tsx).
import { CLOSED, STATES, fold, nameOf, type Field, type State } from "../lib/desk";
import { GLYPH, StateIcon, fieldIcon } from "../ui/icons";
import { issues } from "../store/issues";
import { openMenu, type MenuItem, type MenuOptions } from "../ui/menu";
import { ui } from "../store/ui";
import { addLink, copyId, copyUrl, remove, setField } from "./actions";
import { openSession } from "../sessions/Dock";
import { refOf, threadIcon, threadsUrl, type FollowedThread } from "./followed";

type Where = Pick<MenuOptions, "anchor" | "x" | "y" | "onClose" | "center" | "icon">;

export function fieldMenu(slug: string, field: Field, current: string, where: Where) {
  valueMenu(field, current, where, (v) => {
    if (v === current) return;
    // The page may redraw its anchor, so the next menu opens where this one was.
    const box = where.anchor?.getBoundingClientRect(), at = box ? { x: box.left, y: box.bottom + 4 } : where;
    void setField(slug, field, v);
    if (field === "state" && v === "waiting") waitingMenu("", at, (who) => setField(slug, "waiting_on", who)); // a wait says on whom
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

export function linkMenu(current: string, where: Where, set: (link: string) => unknown) {
  openMenu({
    ...where, filter: "input", className: "folders", query: current, placeholder: "Paste a Jira, GitHub or Slack link…",
    items: () => [], empty: "Enter adds a Jira ticket, pull request or Slack thread",
    onEnter: (typed) => set(typed.trim()),
  });
}

export function addLinkMenu(slug: string, where: Where, current = "") {
  linkMenu(current, where, async (link) => {
    if (link && !(await addLink(slug, link))) addLinkMenu(slug, where, link);
  });
}

export function threadMenu(slug: string, placeholder: string, where: Where, which: (t: FollowedThread) => unknown, choose: (t: FollowedThread) => unknown) {
  const threads: Promise<FollowedThread[]> = fetch(threadsUrl(slug)).then((res) => res.json()).then((page: { threads: FollowedThread[] }) => page.threads.filter(which));
  openMenu({
    ...where, filter: "input", className: "wide", placeholder, empty: "No thread matches",
    items: async (q) => {
      const words = fold(q).split(/\s+/).filter(Boolean);
      return (await threads).filter((t) => words.every((w) => fold(`${t.title ?? ""} ${t.name}`).includes(w)))
        .map((t) => ({ icon: threadIcon(t), label: t.title || t.name, hint: t.title ? refOf(t) : undefined, run: () => choose(t) }));
    },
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

export interface ActionTarget {
  slug: string;
  title: string;
  state: string;
  priority: string;
  parent: string | null;
}

// The actions on one issue: a row's right-click menu, and the issue page's "…" button.
export function actionsMenu(issue: ActionTarget, where: Where, here: string | null) {
  const session = issues.sessionOf(issue.slug);
  const items: MenuItem[] = [
    { group: 0, icon: fieldIcon("state", issue.state), label: "Status", hint: "S", key: "s", more: true,
      run: () => fieldMenu(issue.slug, "state", issue.state, where) },
    { group: 0, icon: fieldIcon("priority", issue.priority), label: "Priority", hint: "P", key: "p", more: true,
      run: () => fieldMenu(issue.slug, "priority", issue.priority, where) },
    { group: 0, icon: GLYPH.parent, label: "Set parent…", more: true, run: () => parentPicker(issue.parent, issue.slug, where, (to) => {
      if (to !== (issue.parent || "")) setField(issue.slug, "parent", to);
    }) },
    { group: 0, icon: GLYPH.plus, label: "Add sub-issue", run: () => ui.openCreator({ parent: issue.slug, parentTitle: issue.title }) },
    { group: 0, icon: GLYPH.link, label: "Add thread…", more: true, run: () => addLinkMenu(issue.slug, where) },
    // An issue's session: its chat, in the middle.
    ...(session ? [
      { group: 1, icon: GLYPH.chat, label: "Open chat", hint: "I", key: "i", run: () => openSession(session, issue.slug) },
    ] : []),
    { group: 1, icon: GLYPH.link, label: "Copy issue URL", run: () => copyUrl(issue.slug) },
    { group: 1, icon: GLYPH.id, label: "Copy issue ID", run: () => copyId(issue.slug) },
    { group: 2, icon: GLYPH.trash, label: "Delete", hint: "Ctrl ⌫", run: () => remove(issue.slug, here) },
  ];
  openMenu({ ...where, className: "actions", items: () => items });
}

// Open issues to sit under, from the server, which leaves out `exclude` and its own sub-issues.
// choose(slug, title) gets "" for No parent.
export function parentPicker(current: string | null, exclude: string, where: Where, choose: (slug: string, title: string) => unknown) {
  const choices: Promise<{ slug: string; title: string; state: State }[]> =
    fetch(`/api/parents?exclude=${encodeURIComponent(exclude)}`).then((res) => res.json());
  openMenu({
    ...where, filter: "input", className: "wide", placeholder: "Set parent…", empty: "No open issue matches",
    items: async (q) => {
      const phrase = fold(q).trim(), words = phrase.split(/\s+/).filter(Boolean);
      type Row = MenuItem & { slug?: string };
      const text = (item: Row) => fold(item.slug ? `${item.label} ${item.slug}` : item.label);
      const none: Row = { icon: GLYPH.none, label: "No parent", current: !current, run: () => choose("", "") };
      const all: Row[] = [none, ...(await choices).map((i) => ({
        icon: <StateIcon state={i.state} />, label: i.title, slug: i.slug, current: i.slug === current, run: () => choose(i.slug, i.title),
      }))];
      // Every word must match; the whole phrase matching puts an issue first.
      return all.filter((item) => words.every((w) => text(item).includes(w)))
        .sort((a, b) => Number(!text(a).includes(phrase)) - Number(!text(b).includes(phrase)));
    },
  });
}

// Works in, for an issue or a new chat: your repos and the folders used before, or a path typed. Tab completes as a
// shell does: what the rows share, so proj gives ~/projects/ rather than the first row's ~/projects/adblock/, and the
// row in focus, with its /, once they share nothing more than what was typed.
export function folderMenu(current: string, anchor: Element, set: (folder: string) => unknown, onClose?: () => void) {
  openMenu({
    anchor, onClose, filter: "input", className: "folders", placeholder: "Search repos, or type ~/path…", empty: "No folder matches",
    items: async (q) => ((await (await fetch(`/api/folders?q=${encodeURIComponent(q)}`)).json()) as string[])
      .map((path) => ({ icon: GLYPH.folder, label: path, current: path === current, run: () => set(path) })),
    onTab: (item, setQuery, shown, typed) => {
      const common = shown.length > 1 ? sharedStart(shown.map((row) => row.label)) : "";
      // Kept only while it still holds every word typed: desk finds ~/projects/desk and ~/.local/share/desk, which
      // share only ~/.
      if (common.length > typed.length && fold(typed).split(/\s+/).every((w) => fold(common).includes(w))) setQuery(common);
      else if (item) setQuery(`${item.label}/`);
    },
    onEnter: (typed) => { if (typed.trim()) set(typed.trim()); },
  });
}

const sharedStart = (texts: string[]) => texts.reduce((common, text) => {
  let n = 0;
  while (n < common.length && common[n] === text[n]) n++;
  return common.slice(0, n);
});

export const isClosed = (state: string) => CLOSED.includes(state as State);
