// The search, one box for everything over the page you are on, and Linear's Cmd K: what you can do beside what you can
// find (actions.tsx), opened by / or Ctrl K. The O menus' box (frame/open.tsx, desk.css's .menu.command), 720px wide,
// 13% down the window, with no dimming. One list, with no tab per kind ("omnibox should be leaner: it has no tab to
// select", the user, 17 Nov). The server finds every kind but the settings (pages.ts, searchPage), which the app
// finds itself (settings.ts). The arrows move, and Esc or a
// click outside closes the box, leaving you where you were. A filter is typed into the bar as key:value, state:done, by
// the names each kind keeps its fields under (the server's fields.ts); Space or Enter at its end turns it into a chip at
// the bar's start; Backspace right after the chips turns the last one back into text. As a filter is typed, a menu
// under it offers the fields its letters start, then the field's values, the one in focus greyed after the caret; Tab
// takes it, Enter takes a value, the arrows move in it, Esc closes it. The chips and the words go to the server as one
// search, which reads the filters itself. A chat's title is found here, on each key, and what the server finds besides
// joins below it, never moving the row in focus (chats.ts).
import * as stylex from "@stylexjs/stylex";
import { action, makeObservable, observable } from "mobx";
import { observer } from "mobx-react-lite";
import { cloneElement, isValidElement, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { go } from "../app/nav";
import type { IssueRow } from "../lib/desk";
import { keyOf } from "../lib/keys";
import { iconOf } from "../lists/parts";
import { CommandInput } from "../ui/CommandInput";
import { FilterChip } from "../ui/FilterChip";
import { openSession } from "../sessions/Dock";
import { pickSetting } from "../settings/choices";
import { issues } from "../store/issues";
import { todos, type Todo } from "../store/todos";
import { ui } from "../store/ui";
import { momentText, readTodo } from "../todos/words";
import { toast } from "../ui/toast";
import { GLYPH, Ring, StateIcon } from "../ui/icons";
import { closeMenu, MenuBox, MenuEmpty, MenuFoot, MenuFootButton, MenuHeading, menuFootKbd, menuKbd, MenuList, menus, MenuRow, overCreator } from "../ui/menu";
import { media } from "../ui/media.stylex";
import { sx } from "../ui/sx";
import { color, radius, shadow, space, type } from "../ui/tokens.stylex";
import { catchKeys, takeCaught } from "./catcher";
import { catalog, findChats } from "./chats";
import { ASKING, guess, reading, SAY_ICON, type Asking, type Choice, type Guess } from "../life/box";
import { life } from "../life/store";
import { picks } from "./picks";
import { escape, findSettings } from "./settings";
import { appActions, matching, subjectActions, subjectNow, type Action, type Subject } from "./actions";

type Kind = "chats" | "issues" | "settings";
const KINDS: { kind: Kind; name: string }[] = [
  { kind: "chats", name: "Chats" },
  { kind: "issues", name: "Issues" },
  { kind: "settings", name: "Settings" },
];
const BEST = 5; // each group's rows in All
const ACTIONS = 8; // the actions shown over what was found
const CHATS_WAIT = 300, WAIT = 100; // ms the keys must stop for before the server is asked

// One row of the answer, as pages.ts's searchPage and settings.ts make them: its title and the line that matched are
// HTML, the words found marked.
interface Hit {
  found?: "browser"; // a chat's title found here, on the key
  kind: "chat" | "issue" | "todo" | "setting" | "action" | "life";
  guess?: Guess;
  todo?: Todo;
  act?: Action; // an action's
  key: string;
  title: string;
  snippet: string;
  session?: string; // a chat's
  folder?: string;
  age?: string;
  issue?: IssueRow | Pick<IssueRow, "slug" | "state"> | null; // an issue's, or a chat's issue: only these two from the browser's list
  date?: string;
  section?: string; // a setting's page
}
interface Group { kind: Kind; count: number; hits: Hit[] }
interface Section { key: string; heading?: string; count?: string; hits: Hit[] }

const actionRow = (a: Action, title = a.label): Hit => ({ kind: "action", key: `action:${a.id}`, title, snippet: "", act: a });

function commandSections(needle: string, subject: Subject | null): Section[] {
  const actions = [...subjectActions(subject), ...appActions()];
  const settings = findSettings(needle, false, true).hits;
  if (needle) {
    const found = [
      ...matching(actions, needle, true).map((m) => ({ score: m.score, hit: actionRow(m.action) })),
      ...settings.map((hit) => ({ score: hit.score, hit: hit as Hit })),
    ].sort((a, b) => b.score - a.score);
    return [{ key: "commands", hits: found.map((f) => f.hit) }];
  }
  const own = subject?.kind === "issue" ? "Issue" : "Chat";
  const grouped = new Map<string, Hit[]>();
  for (const a of actions) {
    const group = a.group ?? own;
    grouped.set(group, [...(grouped.get(group) ?? []), actionRow(a, a.short)]);
  }
  return [
    ...[...grouped].map(([heading, hits]) => ({ key: heading, heading, hits })),
    { key: "settings", heading: "Settings", hits: settings },
  ];
}

function remembered(needle: string, commands: boolean, subject: Subject | null, listed: Hit[]): Hit | undefined {
  for (const key of picks.last(needle, commands)) {
    const there = listed.find((h) => h.key === key);
    if (there) return there;
    if (key.startsWith("action:")) {
      const a = [...subjectActions(subject), ...appActions()].find((x) => `action:${x.id}` === key);
      if (a) return actionRow(a);
    } else if (key.startsWith("setting/")) {
      const hit = findSettings("", false).hits.find((h) => h.key === key);
      if (hit) return hit;
    } else if (key.startsWith("chat/")) {
      const row = catalog.rows.find((c) => `chat/${c.id}` === key);
      if (row) return findChats([row], needle, 1).hits[0] ?? findChats([row], "", 1).hits[0];
    } else {
      const issue = issues.bySlug.get(key);
      if (issue) return { kind: "issue", key, title: escape(issue.title), snippet: "", issue };
    }
  }
}

// Each kind's fields, as the server's fields.ts names them, asked for as the box opens (step 2.1): which key:value
// turns into a chip, and the labels and icons its values show.
interface Value { value: string; label: string; icon: string | null }
interface Field { name: string; type: "set" | "date" | "number"; values: Value[] }
type Fields = Partial<Record<Kind, Field[]>>;
let known: Fields = {}; // as the box last had them, so that it draws its chips at once as it opens again

// A key's field: the lit kind's, or in All any kind's.
const fieldOf = (fields: Fields, kind: Kind | "", key: string) =>
  (kind ? [kind] : KINDS.map((k) => k.kind)).flatMap((k) => fields[k] ?? []).find((f) => f.name === key);
// Every kind's field of that name, the lit kind's first: state is an issue's and a chat's.
const fieldsNamed = (fields: Fields, kind: Kind | "", key: string) =>
  KINDS.map((k) => k.kind).sort((a, b) => Number(b === kind) - Number(a === kind)).flatMap((k) => fields[k] ?? []).filter((f) => f.name === key);

// A filter as typed, key:value, as fields.ts's read takes it: `-` before it is "is not", and a comma between values
// "either", as GitHub's search has them (step 1.2).
interface Filter { not: boolean; key: string; values: string[] }
const TOKEN = /^(-?)([a-z_]+(?:\.[a-z_]+)?):(.*)$/i;
function filterOf(text: string): Filter | null {
  const m = TOKEN.exec(text), values = m?.[3].split(",").filter(Boolean) ?? [];
  return m && values.length ? { not: !!m[1], key: m[2].toLowerCase(), values } : null;
}
const textOf = (f: Filter) => `${f.not ? "-" : ""}${f.key}:${f.values.join(",")}`;

// What a chip says: the field; is, or is not; before or after for a date, < or > for a number; then its values by their
// labels, joined by "or", with the first one's icon. A value is labelled by the first of the fields that has it.
const COMPARE: Record<string, string> = { "<": "before", ">": "after", "<=": "on or before", ">=": "on or after" };
function chipWords(f: Filter, named: Field[]) {
  const field = named[0], ops = f.values.map((v) => /^(?:<=|>=|<|>)?/.exec(v)![0]);
  const op = field && field.type !== "set" && ops.every((o) => o === ops[0]) ? ops[0] : "";
  const value = (v: string) => named.flatMap((n) => n.values).find((x) => x.value.toLowerCase() === v.toLowerCase());
  const said = !op ? "is" : field.type === "date" ? COMPARE[op] : op;
  return {
    op: !f.not ? said : op ? `not ${said}` : "is not",
    values: f.values.map((v) => value(v)?.label ?? v.slice(op.length)).join(" or "),
    icon: f.values.length < 3 ? iconOf(value(f.values[0])?.icon, true) : null,
  };
}

// What the menu under the caret offers (step 1.2's Typing): the fields a key's first two letters start, the lit kind's
// or in All every kind's, with issue. for a chat's issue's own; after issue., those; after a colon, the field's values
// the letters after it start, then those that hold them, the ones typed already left out. A date offers today, before
// it and after it. Each offer is the whole filter it leaves typed: a field's name and its colon, or the filter with it.
interface Offer { take: string; name: string; label: string; icon?: ReactNode; value: boolean }
interface Menu { start: number; typed: string; heading: string; offers: Offer[] }
const DATES: Value[] = [
  { value: "today", label: "today", icon: "glyph-calendar" },
  { value: "<today", label: "before today", icon: "glyph-calendar" },
  { value: ">today", label: "after today", icon: "glyph-calendar" },
];
const TYPING = /^(-?)([a-z_]*(?:\.[a-z_]*)?)(?::(.*))?$/i;

function menuAt(text: string, caret: number, fields: Fields, kind: Kind | ""): Menu | null {
  if (caret < 0 || /^\S/.test(text.slice(caret))) return null; // a selection, or inside a word
  const start = text.slice(0, caret).search(/\S*$/), typed = text.slice(start, caret), m = TYPING.exec(typed);
  if (!m) return null;
  const [, not, key, after] = m, low = key.toLowerCase(), heading = kind ? KINDS.find((k) => k.kind === kind)!.name : "All";
  if (after === undefined) {
    if (low.length < 2) return null; // one letter picks a kind (step 2.5)
    const own = first((kind ? [kind] : KINDS.map((k) => k.kind)).flatMap((k) => fields[k] ?? []), (f) => f.name);
    const dot = low.indexOf(".");
    const offers: Offer[] = own.filter((f) => f.name.startsWith(low) && f.name.includes(".") === dot >= 0)
      .map((f) => ({ take: `${not}${f.name}:`, name: `${f.name.slice(dot + 1)}:`, label: hint(f), value: false }));
    const its = own.filter((f) => f.name.startsWith("issue."));
    if (dot < 0 && its.length && "issue.".startsWith(low))
      offers.push({ take: `${not}issue.`, name: "issue.", label: its.map((f) => f.name.slice(6)).join(", "), value: false });
    return offers.length ? { start, typed, heading: dot < 0 ? heading : low.slice(0, dot), offers } : null;
  }
  const named = kind ? [fieldOf(fields, kind, low)].filter((f) => !!f) : fieldsNamed(fields, kind, low);
  if (!named.length) return null; // red once a chip: the kind has no such field
  const values = named[0].type === "date" ? DATES : first(named.flatMap((f) => f.values), (v) => v.value);
  const parts = after.split(","), part = parts.pop()!.toLowerCase(), had = new Set(parts.map((p) => p.toLowerCase()));
  const left = values.filter((v) => !had.has(v.value.toLowerCase()));
  const starts = (v: Value) => [v.value, v.label].some((s) => s.toLowerCase().startsWith(part));
  const holds = (v: Value) => !starts(v) && [v.value, v.label].some((s) => s.toLowerCase().includes(part));
  const offers = [...left.filter(starts), ...left.filter(holds)].map((v) => ({
    take: `${not}${named[0].name}:${[...parts, v.value].join(",")}`, name: v.value,
    label: v.label.toLowerCase() === v.value.toLowerCase() ? "" : v.label, icon: iconOf(v.icon, true), value: true,
  }));
  return offers.length ? { start, typed, heading: named[0].name, offers } : null;
}

// The first of each name, in order: in All, state is Chats' before Issues'.
const first = <T,>(all: T[], name: (t: T) => string) => all.filter((t, i) => all.findIndex((u) => name(u) === name(t)) === i);

// What a field's row says at its right: its first values, or the kind of value it takes.
function hint(f: Field) {
  if (f.type !== "set") return f.type === "date" ? "a day" : "a number";
  return f.values.slice(0, 4).map((v) => v.value).join(", ") + (f.values.length > 4 ? ", …" : "");
}

// The width of text in the box's own font, which places the menu under the word typed and the completion after it.
let canvas: HTMLCanvasElement | null = null;
function widthOf(text: string, box: HTMLInputElement) {
  const ctx = (canvas ??= document.createElement("canvas")).getContext("2d")!;
  ctx.font = getComputedStyle(box).font;
  return ctx.measureText(text).width;
}

// What the box opens on: Chats with nothing typed ("wanna search for sessions, usually the most", the user, 1 Nov), or
// an old /search address's words in All (app/routes.tsx).
interface Start { query: string; subject: Subject | null; todo: boolean; asking: Asking | null }

class Search {
  open = false;
  start: Start = { query: "", subject: null, todo: false, asking: null };
  constructor() {
    makeObservable(this, { open: observable, show: action, hide: action });
  }
  show(query?: string, todo = false, asking: Asking | null = null) {
    const subject = query === undefined && !todo && !asking ? subjectNow() : null; // before a menu closing moves the focus
    closeMenu();
    life.fresh();
    catchKeys(); // what is typed before the box draws (catcher.tsx)
    this.start = { query: query ?? "", subject, todo, asking };
    this.open = true;
    menus.raise(true);
  }
  hide() {
    this.open = false;
    menus.raise(false);
  }
}
export const search = new Search();
export const openSearch = (query?: string, o?: { todo?: boolean; life?: Asking }) => search.show(query, o?.todo, o?.life);
export const closeSearch = () => search.hide();

// This opening of the box, told to the server's search log as it closes (searchlog.ts).
interface Visit { opened: number; keys: number; serverMs: number | null; query: string; tab: string; picked: Record<string, unknown> }
let visit: Visit | null = null;

function tellVisit() {
  if (!visit) return;
  const { opened, keys, serverMs, query, tab, picked } = visit;
  visit = null;
  void fetch("/api/page/search/log", { method: "POST", keepalive: true, headers: { "content-type": "application/json" },
    body: JSON.stringify({ tab, query, ...picked, took_ms: picked.took_ms ?? performance.now() - opened, keys, server_ms: serverMs }) }).catch(() => {});
}

// Where a hit opens: a chat in its issue's place, or its own.
function openHit(h: Hit, rank: number) {
  if (h.guess) { closeSearch(); h.guess.run?.(); return; }
  if (h.act) {
    if (visit) visit.picked = { picked_kind: "action", picked: h.act.id, picked_title: h.act.label, picked_from: "browser", rank, took_ms: performance.now() - visit.opened };
    closeSearch();
    void h.act.run();
    return;
  }
  if (visit) visit.picked = { picked_kind: h.kind, picked: h.key, picked_title: h.title.replace(/<\/?mark>/g, ""),
    picked_from: h.found ?? (h.kind === "setting" ? "browser" : "server"), rank, took_ms: performance.now() - visit.opened };
  closeSearch();
  if (h.kind === "todo") openTodo(h.todo!);
  else if (h.kind === "chat") openSession(h.session!, h.issue?.slug);
  else if (h.kind === "issue") go(`/issue/${h.issue!.slug}`);
  else pickSetting(h.key.slice("setting/".length), h.title.replace(/<\/?mark>/g, ""));
}

function openTodo(t: Todo) {
  const key = `todo:${t.id}`;
  go("/todos");
  setTimeout(() => {
    ui.focus(key);
    document.querySelector(`[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: "center" });
  }, 200);
}

const stateOf = (i: Pick<IssueRow, "slug" | "state">) => issues.bySlug.get(i.slug)?.state ?? i.state;

function icon(h: Hit): ReactNode {
  switch (h.kind) {
    case "chat": return h.issue ? <StateIcon state={stateOf(h.issue)} /> : <Ring />;
    case "issue": return <StateIcon state={stateOf(h.issue!)} />;
    case "todo": return GLYPH.todo;
    case "setting": return GLYPH.sliders;
    case "action": return h.act!.icon;
    case "life": return h.guess!.icon;
  }
}

// What a row says at its right (step 1.5): where and when for a chat, an issue's project label and date, a setting's page.
function where(h: Hit): string {
  switch (h.kind) {
    case "chat": return [h.folder, h.age].filter(Boolean).join(" · ");
    case "issue": return [h.issue && "labels" in h.issue ? h.issue.labels?.project : null, h.date].filter(Boolean).join(" · ");
    case "todo": return momentText(h.todo!.due, h.todo!.place);
    case "setting": return h.section!;
    case "action": return h.act!.says ?? "";
    case "life": return h.guess!.says;
  }
}

const many = (n: number) => n.toLocaleString("en-US");

const iconAt16 = (icon: ReactNode) => {
  if (!isValidElement(icon)) return icon;
  if (icon.type === "svg") return cloneElement(icon as ReactElement<{ width?: number; height?: number }>, { width: 16, height: 16 });
  if (icon.type === StateIcon) return cloneElement(icon as ReactElement<{ size?: number }>, { size: 16 });
  return icon;
};

// An action's keys, as Linear's command menu draws them: each in its box, and "then" between two pressed in turn.
const keysOf = (hint: string) => hint.split(" ").map((k, i) => (k === "then" ? <span key={i} {...stylex.props(st.then)}>then</span> : <kbd key={i} {...menuKbd()}>{k}</kbd>));

const SearchView = observer(function SearchView() {
  const start = search.start;
  const [query, setQuery] = useState(start.query);
  const [chips, setChips] = useState<Filter[]>([]);
  const tab = "" as Kind | ""; // one list, every kind ("it has no tab to select", the user, 17 Nov)
  const [subject, setSubject] = useState(start.subject);
  const [adding, setAdding] = useState(start.todo);
  const [asking, setAsking] = useState(start.asking);
  const [choiceAt, setChoiceAt] = useState(0);
  const [fields, setFields] = useState(known);
  const [answer, setAnswer] = useState<{ q: string; tab: Kind | ""; kinds: Group[] } | null>(null); // the server's latest
  const [at, setAt] = useState<string | null>(null); // the row in focus, by its key
  const [caret, setCaret] = useState(-1); // where the caret is, -1 while text is selected
  const [lit, setLit] = useState({ at: "", i: 0 }); // the menu's offer in focus, for the word it offers for
  const [shut, setShut] = useState(""); // the word whose menu Esc closed
  const el = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), caretTo = useRef<number | null>(null);
  const menuEl = useRef<HTMLDivElement>(null), ghost = useRef<HTMLSpanElement>(null);
  // The search: the chips, then what is typed, filters typed but not yet chips among it.
  const q = [...chips.map(textOf), query.trim()].filter(Boolean).join(" ");
  // A key:value whose key some kind has is a filter; any other, as a link's http:, is a word.
  const isFilter = (text: string) => { const f = filterOf(text); return !!f && !!fieldOf(fields, "", f.key); };
  const typed = query.split(/\s+/).filter(Boolean);
  const commands = !chips.length && query.startsWith(">");
  const words = commands ? query.slice(1).trim() : typed.filter((t) => !isFilter(t)).join(" ");
  const filtered = !commands && (chips.length > 0 || typed.some(isFilter));

  useEffect(() => {
    fetch("/api/page/search/fields").then((res) => res.json()).then((f: Fields) => { known = f; setFields(f); });
  }, []);

  useEffect(() => {
    void catalog.load();
    void picks.load();
    visit = { opened: performance.now(), keys: 0, serverMs: null, query: "", tab: "", picked: {} };
    return tellVisit;
  }, []);
  // What it ends on, and each change to what is typed.
  const typedAt = useRef(q);
  if (visit) {
    if (typedAt.current !== q) visit.keys++;
    typedAt.current = q;
    Object.assign(visit, { query: q, tab });
  }

  // Chats, in Chats and All with no filter, since the browser holds no chat's fields.
  const local = !commands && !filtered && (tab === "chats" || !tab);

  // The server is asked once the keys stop, and an older question is called off: each one it takes while typing queued
  // behind the last, on one thread, so the last key's answer took 0.3 to 2.4 s in a real browser (5 Nov). Chats wait
  // longest, since their titles are already listed.
  useEffect(() => {
    if (commands || adding || asking) return;
    const off = new AbortController();
    const timer = setTimeout(() => {
      const asked = performance.now();
      fetch(`/api/page/search?${new URLSearchParams({ q, kind: tab })}`, { signal: off.signal })
        .then((res) => res.json()).then(({ kinds }: { kinds: Group[] }) => {
          if (visit) visit.serverMs = performance.now() - asked;
          setAnswer({ q, tab, kinds });
        })
        .catch((error) => { if (error.name !== "AbortError") throw error; });
    }, local ? CHATS_WAIT : /\S/.test(q) ? WAIT : 0);
    return () => { clearTimeout(timer); off.abort(); };
  }, [q, tab, local, commands, adding, asking]);

  // Chats' titles found here, then what the server found that they lack, once it answers this search. All holds the best
  // 5 of a kind with words, as the server does.
  const answered = answer?.q === q && answer.tab === tab;
  const limit = !tab && words ? BEST : 100;
  const titled = useMemo(() => (local ? findChats(catalog.rows, words, limit) : null), [local, catalog.rows, words, limit]);
  const groups = useMemo(() => {
    if (!answer && !titled) return null;
    // All lists the chats alone before anything is typed (step 1.4), and its best 5 of each kind after. The settings
    // have no fields, so a filter leaves them out (step 1.3).
    const settings = findSettings(words, filtered), listed = tab === "settings" ? settings.hits : !tab && words ? settings.hits.slice(0, BEST) : [];
    const kinds = (answer?.kinds ?? []).filter((g) => !titled || g.kind !== "chats");
    if (!titled) return [...kinds, { ...settings, hits: listed }];
    const them = answered ? answer.kinds.find((g) => g.kind === "chats") : undefined;
    const mine = new Set(titled.hits.map((h) => h.key));
    const hits: Hit[] = [...titled.hits, ...(them?.hits ?? []).filter((h) => !mine.has(h.key))].slice(0, limit);
    return [{ kind: "chats" as const, count: Math.max(them?.count ?? 0, titled.count, hits.length), hits }, ...kinds, { ...settings, hits: listed }];
  }, [titled, answer, answered, words, filtered, tab, limit]);

  // Linear's command menu: the subject's actions alone until something is typed; with none, New chat and New issue over
  // the chats.
  const acts = filtered ? [] : words ? matching([...subjectActions(subject), ...appActions()], words).slice(0, ACTIONS).map((m) => m.action)
    : subject ? subjectActions(subject) : appActions().slice(0, 2);
  const shown = subject && !words && !filtered ? [] : (groups ?? []).filter((g) => g.hits.length);
  const todoHits: Hit[] = !commands && !filtered && words
    ? todos.find(words.toLowerCase().split(/\s+/).filter(Boolean)).slice(0, BEST).map((t) => ({ kind: "todo" as const, key: `todo:${t.id}`, title: escape(t.title), snippet: "", todo: t }))
    : [];
  const kinds: Section[] = shown.map((g) => ({
    key: g.kind, heading: KINDS.find((k) => k.kind === g.kind)!.name,
    count: g.count > g.hits.length ? `${many(g.hits.length)} of ${many(g.count)}` : many(g.count), hits: g.hits,
  }));
  if (todoHits.length) {
    const at = kinds.findIndex((k) => k.key === "settings");
    kinds.splice(at < 0 ? kinds.length : at, 0, { key: "todos", heading: "Todos", count: many(todoHits.length), hits: todoHits });
  }
  const guessed = words && !commands && !filtered ? guess(words) : null;
  const found: Section[] = commands ? commandSections(words, subject) : [...(guessed ? [{ key: "life", hits: [{ kind: "life" as const, key: guessed.key, title: escape(guessed.title), snippet: "", guess: guessed }] }] : []), { key: "actions", hits: acts.map((a) => actionRow(a)) }, ...kinds];
  const top = words && !filtered ? remembered(words, commands, subject, found.flatMap((s) => s.hits)) : undefined;
  const sections: Section[] = (top ? [{ key: "top", hits: [top] }, ...found.map((s) => ({ ...s, hits: s.hits.filter((h) => h.key !== top.key) }))] : found)
    .filter((s) => s.hits.length);
  const rows = sections.flatMap((s) => s.hits);
  const focused = rows.find((h) => h.key === at) ?? rows[0];

  // The menu under the caret, unless Esc closed it for this word, and its offer in focus, the first for a new word.
  const offered = commands ? null : menuAt(query, caret, fields, tab);
  const word = offered ? `${offered.start}:${offered.typed}` : "";
  const menu = offered && word !== shut ? offered : null;
  const litAt = menu && lit.at === word ? Math.min(lit.i, menu.offers.length - 1) : 0;
  // What the offer in focus adds to the word, greyed after the caret when it ends what is typed.
  const take = menu?.offers[litAt].take ?? "";
  const rest = menu && caret === query.length && take.toLowerCase().startsWith(menu.typed.toLowerCase()) ? take.slice(menu.typed.length) : "";

  const track = () => {
    const box = input.current;
    setCaret(box && box.selectionStart === box.selectionEnd ? box.selectionStart ?? -1 : -1);
  };
  // Text a chip or an offer leaves or puts back, with the caret where it belongs.
  const retype = (text: string, to: number) => {
    setQuery(text);
    caretTo.current = to;
  };
  useLayoutEffect(() => {
    if (caretTo.current === null) return;
    input.current?.setSelectionRange(caretTo.current, caretTo.current);
    caretTo.current = null;
    track();
  }, [query, chips]);
  // The filter text holds from start to end as a chip: it leaves the text, and the caret stays where it began.
  function chipOf(text: string, start: number, end: number): boolean {
    const f = filterOf(text.slice(start, end));
    if (!f || !fieldOf(fields, "", f.key)) return false;
    setChips((now) => [...now, f]);
    retype(text.slice(0, start) + text.slice(end).trimStart(), start);
    return true;
  }
  // Space or Enter at the end of a filter turns it into a chip.
  function chipAt(): boolean {
    const box = input.current, end = box?.selectionStart ?? -1, text = box?.value ?? ""; // the box's own, ahead of a draw
    if (!box || text.startsWith(">") || end !== box.selectionEnd || /^\S/.test(text.slice(end))) return false;
    return chipOf(text, text.slice(0, end).search(/\S*$/), end);
  }
  // An offer taken, by Tab, Enter among values, or a click: a field's name and colon, typed for its value to follow; a
  // value, the filter made a chip.
  function takeOffer(i: number) {
    const box = input.current, o = menu?.offers[i];
    if (!box || !menu || !o) return;
    const text = box.value, end = menu.start + menu.typed.length, next = text.slice(0, menu.start) + o.take + text.slice(end);
    if (!o.value || !chipOf(next, menu.start, menu.start + o.take.length)) retype(next, menu.start + o.take.length);
    box.focus();
  }
  const light = (step: number) => menu && setLit({ at: word, i: (litAt + step + menu.offers.length) % menu.offers.length });
  // A chip back into text, at its start, to change it: Backspace right after the chips, or a click on its values.
  function unchip(i: number) {
    const text = textOf(chips[i]);
    setChips((now) => now.filter((_, j) => j !== i));
    retype(query.trim() ? `${text} ${query.trimStart()}` : text, text.length);
    input.current?.focus();
  }

  const dropSubject = () => setSubject(null);
  const read = useMemo(() => (adding ? readTodo(query) : null), [adding, query]);
  const leave = () => { setAdding(false); setAsking(null); input.current?.focus(); };
  const said = asking ? reading(asking, query) : null;
  const choice = said?.choices[Math.min(choiceAt, said.choices.length - 1)];
  const choose = (c: Choice | undefined) => { if (c) { closeSearch(); c.run(); } };
  const pick = (h: Hit, rank: number) => {
    if (h.guess?.asking) { setAsking(h.guess.asking); setChoiceAt(0); input.current?.focus(); } else openHit(h, rank);
  };
  const add = () => {
    if (!read?.title) return;
    const { title, due, place } = read;
    const said = place || due ? ` for ${momentText(due, place, true).toLowerCase()}` : "";
    closeSearch();
    void todos.add({ title, due, place }).then((id) => {
      if (id !== null) toast(`Todo added${said}`, { label: "Undo", run: () => void todos.remove(id) });
    });
  };
  const state = useRef({ rows, focused, query, chips, chipAt, unchip, menu, litAt, takeOffer, light, shutMenu: () => {}, composing: false, subject, dropSubject, adding, leave, add, asking, said, choice, choose, pick });
  Object.assign(state.current, { rows, focused, query, chips, chipAt, unchip, menu, litAt, takeOffer, light, shutMenu: () => setShut(word), subject, dropSubject, adding, leave, add, asking, said, choice, choose, pick });


  useEffect(() => {
    input.current?.focus();
    const caught = takeCaught();
    if (caught) retype(caught, caught.length);
    else input.current?.select(); // an old address's words: typing starts afresh, and Enter or an arrow carries on
    function onKey(e: KeyboardEvent) {
      const s = state.current, k = keyOf(e), box = input.current;
      if (e.isComposing || s.composing) return; // the input method owns this key
      const inBox = !!box && document.activeElement === box;
      const move = (step: number) => {
        const i = s.rows.indexOf(s.focused!) + step;
        if (s.rows[i]) setAt(s.rows[i].key);
      };
      const down = k === "ArrowDown" || (e.ctrlKey && k === "n"), up = k === "ArrowUp" || (e.ctrlKey && k === "p");
      if (s.adding) {
        if (k === "Escape" || (k === "Backspace" && inBox && box.selectionStart === 0 && box.selectionEnd === 0)) s.leave();
        else if (k === "Enter") s.add();
        else if (k === "k" && (e.ctrlKey || e.metaKey)) closeSearch();
        else return;
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (s.asking) {
        const all = s.said?.choices ?? [], i = all.indexOf(s.choice!);
        if (k === "Escape" || (k === "Backspace" && inBox && box.selectionStart === 0 && box.selectionEnd === 0)) s.leave();
        else if (down || up) setChoiceAt(Math.max(0, Math.min(all.length - 1, i + (down ? 1 : -1))));
        else if (k === "Enter") s.choose(s.choice);
        else if (k === "k" && (e.ctrlKey || e.metaKey)) closeSearch();
        else return;
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      let handled = true;
      if (k === "Escape") { if (s.menu) s.shutMenu(); else closeSearch(); } // the menu first, then the box
      else if (k === " " && inBox && s.chipAt()) { /* a chip */ }
      else if (k === "Backspace" && inBox && s.chips.length && box.selectionStart === 0 && box.selectionEnd === 0) s.unchip(s.chips.length - 1);
      // Linear's: Backspace in an empty box lets the subject go, for the app's actions.
      else if (k === "Backspace" && inBox && s.subject && !box.value) s.dropSubject();
      else if (k === "k" && (e.ctrlKey || e.metaKey)) closeSearch();
      else if (s.menu && (down || up)) s.light(down ? 1 : -1);
      else if (down) move(1);
      else if (up) move(-1);
      // Enter takes a value; letters that start a field may be words searched for, so there it opens the hit.
      else if (k === "Enter") { if (s.menu?.offers[s.litAt].value) s.takeOffer(s.litAt); else if (!(inBox && s.chipAt()) && s.focused) s.pick(s.focused, s.rows.indexOf(s.focused)); }
      else if (k === "Tab" && !e.shiftKey && s.menu) s.takeOffer(s.litAt);
      else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
    // A click outside closes it; the menu, drawn over the page, is inside.
    const onDown = (e: MouseEvent) => {
      if (!el.current?.contains(e.target as Element) && !menuEl.current?.contains(e.target as Element)) closeSearch();
    };
    addEventListener("keydown", onKey, true);
    document.addEventListener("mousedown", onDown, true);
    return () => {
      removeEventListener("keydown", onKey, true);
      document.removeEventListener("mousedown", onDown, true);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    el.current?.querySelector("li[data-on]")?.scrollIntoView({ block: "nearest" });
  }, [focused?.key]);
  // A subject let go starts the list at its top.
  useLayoutEffect(() => {
    el.current?.querySelector("ul")?.scrollTo({ top: 0 });
  }, [subject]);
  // The menu under the word typed, its rows lined up with it, and kept in the window; the completion after the caret,
  // while the text fits the bar.
  useLayoutEffect(() => {
    const box = input.current, list = menuEl.current, after = ghost.current;
    if (!box) return;
    const r = box.getBoundingClientRect(), pad = parseFloat(getComputedStyle(box).paddingLeft); // the text starts past the caret's room
    if (list && menu) {
      const x = r.left + pad + widthOf(query.slice(0, menu.start), box) - box.scrollLeft - 14;
      list.style.left = `${Math.max(8, Math.min(x, innerWidth - list.offsetWidth - 8))}px`;
      list.style.top = `${r.bottom + 8}px`;
      list.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
    }
    if (after) {
      after.style.left = `${box.offsetLeft + pad + widthOf(query, box)}px`;
      after.style.top = `${box.offsetTop}px`;
      after.style.visibility = box.scrollWidth > box.clientWidth ? "hidden" : "";
    }
  });

  const row = (h: Hit) => (
    <MenuRow key={h.key} on={h === focused} data-on={h === focused || undefined}
      onMouseMove={() => { if (h !== focused) setAt(h.key); }} onMouseDown={(e) => { if (e.button === 0) pick(h, rows.indexOf(h)); }}>
      <span {...stylex.props(st.ic, h.kind === "action" && h !== focused && st.actionIc)}>{icon(h)}</span>
      {h.act ? <span {...stylex.props(st.title)}>{h.title}</span> : <span {...stylex.props(st.title)} dangerouslySetInnerHTML={{ __html: h.title }} />}
      {h.snippet && <span {...stylex.props(st.match)} dangerouslySetInnerHTML={{ __html: h.snippet }} />}
      {h.act && !h.act.says ? h.act.hint && <span {...stylex.props(st.keys)}>{keysOf(h.act.hint)}</span> : <span {...stylex.props(st.where)}>{where(h)}</span>}
    </MenuRow>
  );
  const list: ReactNode[] = sections.flatMap((s) => [
    s.heading && <MenuHeading key={`h-${s.key}`} xstyle={st.heading}>{s.heading}{s.count && <span {...stylex.props(st.all)}>{s.count}</span>}</MenuHeading>,
    ...s.hits.map(row),
  ]);
  if (!rows.length && (commands || groups)) list.push(<MenuEmpty key="empty">{!commands && !answered ? "Searching…" : filtered ? "No results with these filters" : "No results"}</MenuEmpty>);

  // A chip is red in a kind that has no such field, which searches it as words (step 1.3): Issues have no status.
  const kindName = KINDS.find((k) => k.kind === tab)?.name;
  const chip = (f: Filter, i: number) => {
    const foreign = !!tab && !fieldOf(fields, tab, f.key) && Object.keys(fields).length > 0;
    const said = chipWords(f, fieldsNamed(fields, tab, f.key));
    return (
      <FilterChip key={`${i}/${textOf(f)}`} search foreign={foreign} title={foreign ? `${kindName} have no ${f.key}: searched as words` : undefined}
        label={f.key} op={said.op} opTitle={f.not ? "Change to is" : "Change to is not"}
        onOp={() => setChips((now) => now.map((x, j) => (j === i ? { ...x, not: !x.not } : x)))}
        icons={said.icon} values={said.values} valuesTitle="Edit as text" onValues={() => unchip(i)}
        onRemove={() => setChips((now) => now.filter((_, j) => j !== i))} />
    );
  };

  return (
    <MenuBox ref={el} command className="search" xstyle={[st.box, overCreator()]} role="dialog" aria-label="Search"
      onMouseDown={(e) => { if (e.target !== input.current) e.preventDefault(); }}>
      {subject && !adding && !asking && (
        <div {...stylex.props(st.subject)} title="Backspace lets it go">
          {subject.kind === "issue" ? <StateIcon state={issues.bySlug.get(subject.slug)?.state ?? "backlog"} size={12} /> : <Ring size={12} />}
          <span {...stylex.props(st.subjectTitle)}>{subject.title}</span>
        </div>
      )}
      <div {...stylex.props(st.head)}>
        <span {...stylex.props(st.glass)}>{GLYPH.search}</span>
        <div {...sx("s-bar", st.bar)} onMouseDown={(e) => { if (e.target === e.currentTarget) input.current?.focus(); }}>
          {adding && <span {...stylex.props(st.subject, st.todoChip)} title="Backspace goes back to searching">{GLYPH.todo}<span>Todo</span></span>}
          {asking && <span {...stylex.props(st.subject, st.todoChip)} title="Backspace goes back to searching">{ASKING[asking].icon}<span>{ASKING[asking].chip}</span></span>}
          {!adding && !asking && chips.map(chip)}
          <CommandInput ref={input} xstyle={st.input} placeholder={asking ? ASKING[asking].empty : adding ? "What needs doing?" : chips.length ? "" : "Type a command or search…"} autoComplete="off" spellCheck={false}
            value={query} onChange={(e) => { setQuery(e.target.value); setShut(""); setChoiceAt(0); track(); }} onSelect={track}
            onCompositionStart={() => { state.current.composing = true; }}
            onCompositionEnd={() => { state.current.composing = false; }} />
          {!adding && !asking && rest && <span ref={ghost} {...stylex.props(st.ghost)} aria-hidden="true">{rest}</span>}
        </div>
        {adding && (read?.due || read?.place) && (
          <span {...stylex.props(st.moment)} title="Read from what you typed">
            {read.place ? GLYPH.home : GLYPH.calendar}<span>{momentText(read.due, read.place, true)}</span>
          </span>
        )}
        {said?.say && <span {...stylex.props(st.moment)}>{SAY_ICON[said.say]}<span>{said.short}</span></span>}
      </div>
      {asking ? (
        <>
          {said?.why && <p {...stylex.props(st.why)}>{said.why}</p>}
          {said && said.choices.length > 0 && (
            <MenuList xstyle={st.list}>
              {said.choices.map((c, i) => (
                <MenuRow key={c.key} on={c === choice} onMouseMove={() => { if (c !== choice) setChoiceAt(i); }} onMouseDown={(e) => { if (e.button === 0) choose(c); }}>
                  <span {...stylex.props(st.ic, c !== choice && st.actionIc)}>{c.icon}</span><span {...stylex.props(st.title)}>{c.label}</span>{c.hint && <span {...stylex.props(st.where)}>{c.hint}</span>}
                </MenuRow>
              ))}
            </MenuList>
          )}
          <MenuFoot xstyle={st.foot}>
            {choice && <MenuFootButton onClick={() => choose(choice)}><kbd {...menuFootKbd()}>↵</kbd>{choice.label}</MenuFootButton>}
            <MenuFootButton onClick={() => leave()}><kbd {...menuFootKbd()}>Esc</kbd>Back to search</MenuFootButton>
          </MenuFoot>
        </>
      ) : adding ? (
        <MenuFoot xstyle={st.foot}>
          <MenuFootButton onClick={() => add()}><kbd {...menuFootKbd()}>↵</kbd>Add todo</MenuFootButton>
          <MenuFootButton onClick={() => leave()}><kbd {...menuFootKbd()}>Esc</kbd>Back to search</MenuFootButton>
        </MenuFoot>
      ) : <><MenuList xstyle={st.list}>{list}</MenuList>
      <MenuFoot xstyle={st.foot}>
        <MenuFootButton onClick={() => { if (focused) pick(focused, rows.indexOf(focused)); }}><kbd {...menuFootKbd()}>↵</kbd>{focused?.guess && !focused.guess.asking ? "Log" : "Open"}</MenuFootButton>
        {!commands && !chips.length && (
          <MenuFootButton onClick={() => { retype(`>${query}`, query.length + 1); input.current?.focus(); }}><kbd {...menuFootKbd()}>&gt;</kbd>Commands</MenuFootButton>
        )}
      </MenuFoot></>}
      {menu && !asking && createPortal(
        <div ref={menuEl} {...stylex.props(st.offers)} role="listbox" aria-label={menu.heading} onMouseDown={(e) => e.preventDefault()}>
          <div {...stylex.props(st.offersHeading)}>{menu.heading}</div>
          {menu.offers.map((o, i) => (
            <div key={o.take} role="option" aria-selected={i === litAt} {...stylex.props(st.offer, i === litAt && st.offerOn)}
              onMouseMove={() => { if (i !== litAt) setLit({ at: word, i }); }} onMouseDown={(e) => { if (e.button === 0) takeOffer(i); }}>
              {o.value && <span {...stylex.props(st.offerIc)}>{iconAt16(o.icon)}</span>}
              <span {...stylex.props(st.offerName, !o.value && st.fieldName)}>{o.name}</span>
              {o.label && <span {...stylex.props(st.offerLabel, !o.value && st.fieldLabel)}>{o.label}</span>}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </MenuBox>
  );
});

export const SearchHost = observer(function SearchHost() {
  useEffect(() => { void catalog.load(); void picks.load(); }, []); // so that the first / finds its chats at once
  return search.open ? createPortal(<SearchView />, document.body) : null;
});

const st = stylex.create({
  box: {
    display: "flex",
    flexDirection: "column",
    top: { default: "13vh", [media.phone]: 8 },
    width: { default: 720, [media.phone]: "calc(100vw - 16px)" },
    maxWidth: { default: "calc(100vw - 32px)", [media.phone]: "none" },
  },
  subject: {
    display: "inline-flex",
    alignSelf: "flex-start",
    alignItems: "center",
    gap: space["--space-6"],
    boxSizing: "border-box",
    maxWidth: "calc(100% - 24px)",
    height: 22,
    marginTop: space["--space-12"],
    marginInline: space["--space-12"],
    marginBottom: 0,
    paddingBlock: 0,
    paddingInline: space["--space-8"],
    borderRadius: radius["--radius-control"],
    backgroundColor: color["--bg-cmd-on"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-tip"],
  },
  todoChip: { marginTop: 0, marginInline: 0, height: 24, alignSelf: "center", flex: "none" },
  moment: {
    display: "inline-flex", alignItems: "center", flex: "none", gap: space["--space-6"], boxSizing: "border-box", height: 24, marginTop: { default: space["--space-8"], [media.phone]: 0 }, marginLeft: { default: 0, [media.phone]: 32 }, marginBottom: { default: 0, [media.phone]: space["--space-8"] },
    paddingBlock: 0, paddingInline: space["--space-8"], borderRadius: radius["--radius-pill"], backgroundColor: color["--bg-cmd-on"],
    fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-medium"], lineHeight: "normal", color: color["--text-tip"],
  },
  why: {
    marginTop: space["--space-2"], marginBottom: space["--space-8"], marginInline: 42, fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-regular"], lineHeight: "20px",
    color: color["--text-tip-key"],
  },
  subjectTitle: { overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" },
  head: {
    display: "flex",
    alignItems: "flex-start",
    gap: space["--space-8"],
    paddingTop: space["--space-6"],
    paddingInline: 18,
    paddingBottom: 0,
    flexWrap: { default: "nowrap", [media.phone]: "wrap" },
  },
  glass: { flex: "none", display: "flex", marginTop: space["--space-12"], color: color["--text-tip"] },
  bar: {
    position: "relative",
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: "0%", [media.phone]: "calc(100% - 40px)" },
    minWidth: 0,
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    rowGap: space["--space-4"],
    columnGap: space["--space-6"],
    boxSizing: "border-box",
    minHeight: 40,
    paddingBlock: space["--space-8"],
    paddingInline: 0,
    cursor: "text",
  },
  input: { flexGrow: 1, flexShrink: 1, flexBasis: 80, minWidth: 80 },
  ghost: {
    position: "absolute",
    height: 24,
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: 400,
    lineHeight: "24px",
    whiteSpace: "pre",
    color: color["--text-cmd-hint"],
    pointerEvents: "none",
  },
  list: {
    maxHeight: { default: "min(560px, calc(87vh - 140px))", [media.phone]: "calc(100dvh - var(--floor) - 140px)" },
    margin: 0,
  },
  heading: { display: "flex", justifyContent: "space-between" },
  all: { fontWeight: type["--weight-regular"], color: color["--text-cmd-hint"] },
  ic: { flex: "none", display: "grid", placeItems: "center", width: 16, height: 16 },
  actionIc: { color: color["--text-tip-key"] },
  title: { flex: "0 1 auto", minWidth: 0, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" },
  match: {
    display: { default: null, [media.phone]: "none" },
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: 40,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    color: color["--text-tip-key"],
  },
  where: {
    flex: "none",
    marginLeft: "auto",
    paddingLeft: space["--space-12"],
    fontSize: type["--font-size-xs"],
    whiteSpace: "nowrap",
    color: color["--text-tip-key"],
  },
  keys: { display: "flex", alignItems: "center", gap: 3, marginLeft: "auto", paddingLeft: space["--space-12"] },
  then: { paddingBlock: 0, paddingInline: 3, fontSize: type["--font-size-xs"], color: color["--text-tip-key"] },
  foot: { gap: space["--space-2"] },
  offers: {
    position: "fixed",
    zIndex: 31,
    boxSizing: "border-box",
    width: 350,
    maxHeight: "min(420px, calc(100vh - 200px))",
    overflowY: "auto",
    paddingBlock: space["--space-4"],
    paddingInline: 0,
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-tip"],
    borderRadius: radius["--radius-card"],
    backgroundColor: color["--bg-tip"],
    boxShadow: shadow["--shadow-keys"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    color: color["--text-cmd-on"],
    scrollbarWidth: "thin",
    scrollbarColor: "var(--scrollbar) transparent",
  },
  offersHeading: {
    display: "flex",
    alignItems: "center",
    boxSizing: "border-box",
    height: 28,
    paddingTop: 0,
    paddingInline: 14,
    paddingBottom: space["--space-2"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-tip-key"],
  },
  offer: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-12"],
    height: 34,
    marginBlock: 0,
    marginInline: space["--space-4"],
    paddingBlock: 0,
    paddingInline: space["--space-10"],
    borderRadius: radius["--radius-control"],
    cursor: "pointer",
  },
  offerOn: { backgroundColor: color["--bg-cmd-on"] },
  offerIc: { flex: "none", display: "grid", placeItems: "center", width: 16, height: 16 },
  offerName: { flex: "0 1 auto", minWidth: 0, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" },
  fieldName: { flex: "none" },
  offerLabel: {
    flex: "0 100 auto",
    minWidth: 0,
    marginLeft: -4,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    color: color["--text-tip-key"],
  },
  fieldLabel: { marginLeft: "auto", paddingLeft: space["--space-12"], fontSize: type["--font-size-xs"] },
});
