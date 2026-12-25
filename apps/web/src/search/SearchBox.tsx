// The search, one box for everything over the page you are on, and Linear's Cmd K: what you can do beside what you can
// find (actions.tsx), opened by / or Ctrl K. The O menus' box (frame/open.tsx, desk.css's .menu.command), 720px wide,
// 13% down the window, with no dimming. One list, with no tab per kind ("omnibox should be leaner: it has no tab to
// select", the user, 17 Nov). The server finds every kind but the settings (pages.ts, searchPage), which the app
// finds itself (settings.ts). A chat's title is found here, on each key, and what the server finds besides
// joins below it, never moving the row in focus (chats.ts).
import * as stylex from "@stylexjs/stylex";
import { action, makeObservable, observable } from "mobx";
import { observer } from "mobx-react-lite";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CommandInput, FieldChip, IconButton } from "luic";
import { finish, finishWord } from "../agents/acts";
import { agentRows, dueText, grouped, rowOf, rowOfSession, statusOf, type AgentRow } from "../agents/listing";
import { prime, usePage } from "../api/page";
import { suggested } from "../app/define";
import { deskPath, go } from "../app/nav";
import { STATUS_NAMES, type IssueRow } from "../lib/desk";
import { keyOf, touch, vimKeys } from "../lib/keys";
import { ago } from "../lib/when";
import { newSession, openSession } from "../sessions/Dock";
import { pickSetting } from "../settings/choices";
import { issues } from "../store/issues";
import { coverPage, uncover } from "../ui/back";
import { GLYPH, LEFT, StateIcon } from "../ui/icons";
import { closeMenu, MenuBox, MenuEmpty, MenuFoot, MenuFootButton, MenuHeading, MenuCap, MenuList, raiseMenus, MenuRow, overCreator } from "../ui/menu";
import { media } from "../ui/media.stylex";
import { sx } from "../ui/sx";
import { color, radius, shadow, space, type } from "../ui/tokens.stylex";
import { appActions, matching, subjectActions, subjectNow, type Action, type Subject } from "./actions";
import { catchKeys, takeCaught } from "./catcher";
import { catalog, findChats, matcher } from "./chats";
import { picks } from "./picks";
import { inScopes, offerFor, scopeIcon, scopeKey, type Scope } from "./scopes";
import { escape, findSettings } from "./settings";

type Kind = "chats" | "issues" | "settings";
const KINDS: Record<Kind, string> = { chats: "Agents", issues: "Issues", settings: "Settings" };
const BEST = 5; // each group's rows in All
const ACTIONS = 8; // the actions shown over what was found
const MOST = 100;
const CHATS_WAIT = 300; // ms the keys must stop for before the server is asked

// One row of the answer, as pages.ts's searchPage and settings.ts make them: its title and the line that matched are
// HTML, the words found marked.
interface Hit {
  found?: "browser"; // a chat's title found here, on the key
  kind: "chat" | "issue" | "ask" | "setting" | "action";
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
  row?: AgentRow;
}
interface Group { kind: Kind; count: number; hits: Hit[] }
interface Section { key: string; heading?: string; count?: string; hits: Hit[] }
interface Found { title: string; snippet: string }

const actionRow = (a: Action, title = a.label, snippet = ""): Hit => ({ kind: "action", key: `action:${a.id}`, title, snippet, act: a });

const rowHit = (r: AgentRow, m: Found = { title: escape(r.title), snippet: "" }): Hit => ({
  kind: r.session ? "chat" : r.slug ? "issue" : "ask", key: r.session ?? r.key, ...m, row: r, session: r.session ?? undefined, issue: r.slug ? issues.bySlug.get(r.slug) as IssueRow | undefined : null,
});

function rowSections(rows: AgentRow[], { byStatus, most }: { byStatus: boolean; most: number }, found?: Map<string, Found>): Section[] {
  let left = most;
  const take = (its: AgentRow[]) => {
    const some = its.slice(0, left);
    left -= some.length;
    return some.map((r) => rowHit(r, found?.get(r.key)));
  };
  return byStatus ? grouped(rows).map(([status, its]) => ({ key: status, heading: STATUS_NAMES[status], hits: take(its) })) : [{ key: "all", hits: take(rows) }];
}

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

interface Start { query: string; subject: Subject | null }

class Search {
  open = false;
  start: Start = { query: "", subject: null };
  constructor() {
    makeObservable<Search, "shut">(this, { open: observable, show: action, shut: action });
  }
  show(query?: string) {
    const subject = query === undefined ? subjectNow() : null; // before a menu closing moves the focus
    closeMenu();
    if (!touch) catchKeys(); // what is typed before the box draws (catcher.tsx)
    this.start = { query: query ?? "", subject };
    if (!this.open) coverPage(() => this.shut());
    this.open = true;
    raiseMenus(true);
  }
  hide(then?: () => void) {
    this.shut();
    uncover(0, then);
  }
  private shut() {
    this.open = false;
    raiseMenus(false);
  }
}
export const search = new Search();
export const openSearch = (query?: string) => search.show(query);
export const closeSearch = (then?: () => void) => search.hide(then);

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
  if (h.act) {
    if (visit) visit.picked = { picked_kind: "action", picked: h.act.id, picked_title: h.act.label, picked_from: "browser", rank, took_ms: performance.now() - visit.opened };
    const run = h.act.run;
    closeSearch(() => void run());
    return;
  }
  if (visit) visit.picked = { picked_kind: h.kind, picked: h.key, picked_title: h.title.replace(/<\/?mark>/g, ""),
    picked_from: h.found ?? (h.kind === "setting" ? "browser" : "server"), rank, took_ms: performance.now() - visit.opened };
  closeSearch(() => {
    if (h.kind === "chat") openSession(h.session!, h.issue?.slug);
    else if (h.kind === "issue") go(`/issue/${h.issue!.slug}`);
    else if (h.kind === "ask") go(`/inbox?i=${encodeURIComponent(h.key)}`);
    else pickSetting(h.key.slice("setting/".length), h.title.replace(/<\/?mark>/g, ""));
  });
}

const stateOf = (i: Pick<IssueRow, "slug" | "state">) => statusOf(i.slug) ?? i.state;
const chatStatus = (h: Hit) => h.row?.status ?? (h.issue ? stateOf(h.issue) : rowOfSession(h.session!)?.status);
const rowOfHit = (h: Hit | undefined): AgentRow | undefined => h && !h.act ? h.row ?? (h.issue ? rowOf(h.issue.slug) : undefined) : undefined;
const plain = (html: string) => new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";

function subjectOf(h: Hit | undefined): Subject | null {
  if (!h || h.kind === "action" || h.kind === "setting") return null;
  const slug = h.row?.slug ?? h.issue?.slug;
  if (slug) return { kind: "issue", slug, title: issues.bySlug.get(slug)?.title ?? plain(h.title) };
  return h.session ? { kind: "chat", session: h.session, title: plain(h.title) } : null;
}

function icon(h: Hit): ReactNode {
  if (h.row) return <StateIcon state={h.row.status} />;
  switch (h.kind) {
    case "chat": {
      const status = chatStatus(h);
      return status ? <StateIcon state={status} /> : GLYPH.chat;
    }
    case "issue": return <StateIcon state={stateOf(h.issue!)} />;
    case "setting": return GLYPH.sliders;
    case "action": return h.act!.icon;
  }
}

// What a row says at its right (step 1.5): where and when for a chat, an issue's project label and date, a setting's page.
function where(h: Hit): string {
  if (h.row) return h.row.due && !["done", "dropped"].includes(h.row.status) ? dueText(h.row.due) : h.row.status === "running" ? "now" : ago(h.row.at);
  switch (h.kind) {
    case "chat": return [h.folder, h.age].filter(Boolean).join(" · ");
    case "issue": return [h.issue && "labels" in h.issue ? h.issue.labels?.project : null, h.date].filter(Boolean).join(" · ");
    case "setting": return h.section!;
    case "action": return h.act!.says ?? "";
    case "ask": return "";
  }
}

const many = (n: number) => n.toLocaleString("en-US");

// An action's keys, as Linear's command menu draws them: each in its box, and "then" between two pressed in turn.
const keysOf = (hint: string) => hint.split(" ").map((k, i) => (k === "then" ? <span key={i} {...stylex.props(st.then)}>then</span> : <MenuCap key={i}>{k}</MenuCap>));

const SearchView = observer(function SearchView() {
  const start = search.start;
  const settings = usePage<{ vim_keys: boolean; group_by_status: boolean }>("/api/settings", "", false).data;
  const vim = vimKeys(settings);
  const listFirst = vim || touch;
  const [query, setQuery] = useState(start.query);
  const [scopes, setScopes] = useState<Scope[]>([]);
  const [target, setTarget] = useState<Subject | null>(null);
  const [answer, setAnswer] = useState<{ q: string; scoped: boolean; kinds: Group[] } | null>(null); // the server's latest
  const [at, setAt] = useState<string | null>(null); // the row in focus, by its key
  const [typing, setTyping] = useState(false);
  const [most, setMost] = useState(MOST);
  const el = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), caretTo = useRef<number | null>(null);
  const typedG = useRef(false);
  const left = useRef<{ query: string; at: string | null }>({ query: "", at: null });
  const subject = start.subject, scoped = scopes.length > 0;
  const commands = !target && !scoped && query.startsWith(">");
  const words = commands ? query.slice(1).trim() : query.trim();
  const q = [...(target ? ["actions:"] : scopes.map(scopeKey)), query.trim()].filter(Boolean).join(" ");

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
    Object.assign(visit, { query: q });
  }

  // The server is asked once the keys stop, and an older question is called off: each one it takes while typing queued
  // behind the last, on one thread, so the last key's answer took 0.3 to 2.4 s in a real browser (5 Nov).
  const asks = !commands && !target && !!words;
  useEffect(() => {
    if (!asks) return;
    const off = new AbortController();
    const timer = setTimeout(() => {
      const asked = performance.now();
      fetch(`/api/page/search?${new URLSearchParams({ q: words, kind: scoped ? "chats" : "" })}`, { signal: off.signal })
        .then((res) => res.json()).then(({ kinds }: { kinds: Group[] }) => {
          if (visit) visit.serverMs = performance.now() - asked;
          setAnswer({ q: words, scoped, kinds });
        })
        .catch((error) => { if (error.name !== "AbortError") throw error; });
    }, CHATS_WAIT);
    return () => { clearTimeout(timer); off.abort(); };
  }, [words, scoped, asks]);

  const answered = answer?.q === words && answer.scoped === scoped;
  const titled = useMemo(() => (asks && !scoped ? findChats(catalog.rows, words, BEST) : null), [asks, scoped, catalog.rows, words]);
  const rows = agentRows(), shape = { byStatus: Boolean(settings?.group_by_status), most };

  function typedSections(): Section[] {
    const acts = [
      ...suggested(words).map((a) => actionRow(a)),
      ...matching([...subjectActions(subject).map((a) => ({ ...a, of: subject!.title })), ...appActions()], words).slice(0, ACTIONS)
        .map(({ action: a }) => actionRow(a, a.label, "of" in a ? escape(a.of as string) : "")),
    ];
    const kinds = answer && !answer.scoped ? answer.kinds : [], them = answered ? kinds.find((g) => g.kind === "chats") : undefined;
    const mine = new Set(titled!.hits.map((h) => h.key));
    const chats: Hit[] = [...titled!.hits, ...(them?.hits ?? []).filter((h) => !mine.has(h.key))].slice(0, BEST);
    const settings = findSettings(words, false);
    const groups: Group[] = [
      { kind: "chats", count: Math.max(them?.count ?? 0, titled!.count, chats.length), hits: chats },
      ...kinds.filter((g) => g.kind !== "chats"),
      { ...settings, hits: settings.hits.slice(0, BEST) },
    ];
    return [{ key: "actions", hits: acts }, ...groups.map((g) => ({
      key: g.kind, heading: KINDS[g.kind], count: g.count > g.hits.length ? `${many(g.hits.length)} of ${many(g.count)}` : many(g.count), hits: g.hits,
    }))];
  }

  function scopedSections(): Section[] {
    const its = inScopes(rows, scopes);
    if (!words) return rowSections(its, shape);
    const match = matcher(words), found = new Map<string, Found>();
    for (const h of answered ? answer.kinds.find((g) => g.kind === "chats")?.hits ?? [] : []) if (h.issue) found.set(h.issue.slug, h);
    for (const r of its) {
      const m = match(r.title, r.slug);
      if (m) found.set(r.key, m);
    }
    return rowSections(its.filter((r) => found.has(r.key)).sort((a, b) => Number(!!found.get(a.key)!.snippet) - Number(!!found.get(b.key)!.snippet)), shape, found);
  }

  function listNow(): Section[] {
    if (target) {
      const acts = subjectActions(target);
      return [{ key: "target", hits: (words ? matching(acts, words, true).map((m) => m.action) : acts).map((a) => actionRow(a)) }];
    }
    if (scoped) {
      const its = scopedSections(), one = scopes.filter((s) => s.kind === "status").length === 1;
      return one ? its.map((s) => ({ ...s, heading: undefined })) : its;
    }
    if (!query) return rowSections(rows, shape);
    const found = commands ? commandSections(words, subject) : words ? typedSections() : [];
    const top = words ? remembered(words, commands, subject, found.flatMap((s) => s.hits)) : undefined;
    return top ? [{ key: "top", hits: [top] }, ...found.map((s) => ({ ...s, hits: s.hits.filter((h) => h.key !== top.key) }))] : found;
  }
  const sections = listNow().filter((s) => s.hits.length);
  const hits = sections.flatMap((s) => s.hits);
  const elsewhere = target || words ? undefined : hits.find((h) => !isHere(h));
  const focused = hits.find((h) => h.key === at) ?? elsewhere ?? hits[0];
  const offer = target ? null : offerFor(query, rows, scopes);
  const ends = target ? null : finishWord(rowOfHit(focused)), about = target ? null : subjectOf(focused);

  // Text a chip or an offer leaves or puts back, with the caret where it belongs.
  const retype = (text: string, focus = !listFirst || typing) => {
    setQuery(text);
    setAt(null);
    caretTo.current = text.length;
    if (focus) input.current?.focus();
  };
  useLayoutEffect(() => {
    if (caretTo.current === null) return;
    input.current?.setSelectionRange(caretTo.current, caretTo.current);
    caretTo.current = null;
  }, [query, scopes, target]);

  function narrow() {
    if (!offer) return;
    setScopes((now) => [...now, offer.scope]);
    retype(offer.rest);
  }
  function widen(i: number) {
    setScopes((now) => now.filter((_, j) => j !== i));
    retype(query);
  }
  function enter(h = focused) {
    const of = subjectOf(h);
    if (target || !of || !subjectActions(of).length) return;
    left.current = { query, at: h!.key };
    coverPage(() => state.current.restore());
    setTarget(of);
    retype("");
  }
  function restore() {
    setTarget(null);
    retype(left.current.query);
    setAt(left.current.at);
  }
  const back = () => uncover(1, () => state.current.restore());
  function end() {
    if (target) {
      const r = target.kind === "issue" ? rowOf(target.slug) : undefined;
      back();
      return void (r && finish(r));
    }
    const r = rowOfHit(focused), i = hits.indexOf(focused!);
    if (!r || !ends) return;
    setAt((hits[i + 1] ?? hits[i - 1])?.key ?? null);
    finish(r);
  }
  const hint = vim && !typing ? `Press I to ${target ? "type an action" : scoped ? "search in these" : "search or filter"}…`
    : target ? "Type an action…" : scoped ? "Search in these…" : "Search, or type a project or status to filter…";
  const worksHere = (keys: string) => !vim || !target || keys.startsWith("Ctrl");
  const pick = (h: Hit) => openHit(h, hits.indexOf(h));
  const move = (step: number) => {
    const to = hits[Math.max(0, Math.min(hits.length - 1, hits.indexOf(focused!) + step))];
    if (to) setAt(to.key);
  };
  const halfList = () => {
    const list = el.current?.querySelector("ul"), row = list?.querySelector("li[data-on]");
    return list && row ? Math.max(1, Math.floor(list.clientHeight / 2 / row.clientHeight)) : 1;
  };
  const command = () => retype(`>${query}`, true);

  function motion(e: KeyboardEvent, k: string): boolean {
    const key = k.toLowerCase(), twice = typedG.current && k === "g";
    typedG.current = false;
    if (e.altKey || e.metaKey) return false;
    if (key === "d" || key === "u") move(key === "d" ? halfList() : -halfList());
    else if (e.ctrlKey) return false;
    else if (key === "j") move(1);
    else if (key === "k") move(-1);
    else if (k === "G") move(Infinity);
    else if (twice) move(-Infinity);
    else if (k === "g") typedG.current = true;
    else if (key === "l" || k === "ArrowRight") enter();
    else if (key === "h" || k === "ArrowLeft") { if (target) back(); }
    else if (k === "Backspace") target ? back() : scoped && widen(scopes.length - 1);
    else if (key === "i") input.current?.focus();
    else if (k === "/") { input.current?.focus(); input.current?.select(); }
    else if (k === ">" && !target && !scoped) commands ? input.current?.focus() : command();
    else return false;
    return true;
  }

  function press(e: KeyboardEvent): boolean {
    const k = keyOf(e), box = input.current, ctrl = e.ctrlKey || e.metaKey;
    const empty = !box?.value, last = !!box && box.selectionStart === box.selectionEnd && box.selectionEnd === box.value.length;
    const first = !!box && box.selectionStart === 0 && box.selectionEnd === 0;
    const normal = vim && document.activeElement !== box;
    if (k === "Escape" && vim && !normal) el.current?.focus();
    else if (k === "Escape") target ? back() : closeSearch();
    else if (k === "k" && ctrl) closeSearch();
    else if (k === "ArrowDown" || (e.ctrlKey && k === "n")) move(1);
    else if (k === "ArrowUp" || (e.ctrlKey && k === "p")) move(-1);
    else if (k === "Enter" && ctrl) end();
    else if (k === "Enter") { if (focused) pick(focused); }
    else if (k === "Tab") { if (!e.shiftKey) narrow(); }
    else if (normal) return motion(e, k);
    else if (k === "ArrowRight" && last && !e.shiftKey && !ctrl && about) enter();
    else if (target && ((k === "Backspace" && empty) || (k === "ArrowLeft" && first))) back();
    else if (k === "Backspace" && first && scoped) widen(scopes.length - 1);
    else return false;
    return true;
  }
  const state = useRef({ press, restore, composing: false });
  Object.assign(state.current, { press, restore });

  useEffect(() => {
    if (vim || (touch && !start.query)) return el.current?.focus();
    input.current?.focus();
    const caught = takeCaught();
    if (caught) retype(caught);
    else input.current?.select(); // an old address's words: typing starts afresh, and Enter or an arrow carries on
  }, [vim]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.isComposing || state.current.composing) return; // the input method owns this key
      if (state.current.press(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
    const onDown = (e: MouseEvent) => {
      if (!el.current?.contains(e.target as Element) && !(e.target as Element).closest("[data-ui=toast]")) closeSearch();
    };
    addEventListener("keydown", onKey, true);
    document.addEventListener("mousedown", onDown, true);
    return () => {
      removeEventListener("keydown", onKey, true);
      document.removeEventListener("mousedown", onDown, true);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const on = el.current?.querySelector("li[data-on]");
    if (on && focused === hits[0]) el.current?.querySelector("ul")?.scrollTo({ top: 0 });
    else on?.scrollIntoView({ block: "nearest" });
  }, [focused?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const row = (h: Hit) => (
    <MenuRow key={h.key} on={h === focused && (!touch || typing)} data-on={h === focused || undefined}
      onMouseMove={() => { if (h !== focused) setAt(h.key); }} onClick={() => pick(h)} onContextMenu={(e) => { e.preventDefault(); enter(h); }}>
      <span {...stylex.props(st.ic, (h.kind === "action" || (h.kind === "chat" && !chatStatus(h))) && h !== focused && st.actionIc)}>{icon(h)}</span>
      {h.act ? <span {...stylex.props(st.title)}>{h.title}</span> : <span {...stylex.props(st.title, h.row?.unread && st.unread)} dangerouslySetInnerHTML={{ __html: h.title }} />}
      {h.snippet && <span {...stylex.props(st.match)} dangerouslySetInnerHTML={{ __html: h.snippet }} />}
      {h.act && !h.act.says ? h.act.hint && !touch && worksHere(h.act.hint) && <span {...stylex.props(st.keys)}>{keysOf(h.act.hint)}</span> : where(h) && <span {...stylex.props(st.where)}>{where(h)}</span>}
    </MenuRow>
  );
  const list: ReactNode[] = sections.flatMap((s) => [
    s.heading && <MenuHeading key={`h-${s.key}`} xstyle={st.heading}>{s.heading}{s.count && <span {...stylex.props(st.all)}>{s.count}</span>}</MenuHeading>,
    ...s.hits.map(row),
  ]);
  if (!hits.length) list.push(<MenuEmpty key="empty">{asks && !answered ? "Searching…" : words ? "No results" : "Nothing here"}</MenuEmpty>);

  return (
    <MenuBox ref={el} command className="search" xstyle={[st.box, overCreator()]} role="dialog" aria-label="Search" tabIndex={-1}
      onMouseDown={(e) => { if (e.target !== input.current) e.preventDefault(); }}>
      {(target || (commands && subject)) && <About of={target ?? subject!} />}
      <div {...stylex.props(st.head)}>
        <IconButton label={target ? "Back" : "Close"} icon={LEFT} onClick={() => (target ? back() : closeSearch())} xstyle={[st.onPhone, st.leave]} />
        <span {...stylex.props(st.glass)}>{GLYPH.search}</span>
        <div {...sx("s-bar", st.bar)} onMouseDown={(e) => { if (e.target === e.currentTarget) input.current?.focus(); }}>
          {!target && scopes.map((s, i) => (
            <FieldChip key={scopeKey(s)} look="search" icon={<span {...stylex.props(st.scopeIc)}>{scopeIcon(s)}</span>} title="Remove filter  Backspace" onClick={() => widen(i)}>{s.name}</FieldChip>
          ))}
          <CommandInput ref={input} xstyle={st.input} autoComplete="off" spellCheck={false}
            placeholder={hint}
            onFocus={() => setTyping(true)} onBlur={(e) => setTyping(document.activeElement === e.target)}
            value={query} onChange={(e) => { setQuery(e.target.value); setAt(null); }}
            onCompositionStart={() => { state.current.composing = true; }}
            onCompositionEnd={() => { state.current.composing = false; }} />
          {offer && (
            <MenuFootButton keys={touch ? "" : "Tab"} title={`Show only ${offer.scope.name}`} onClick={narrow}>
              <span {...stylex.props(st.offer)}>{scopeIcon(offer.scope)}{offer.scope.name}<span {...stylex.props(st.all)}>{many(offer.count)}</span></span>
            </MenuFootButton>
          )}
        </div>
        {!target && <IconButton label="New chat" icon={GLYPH.plus} onClick={() => closeSearch(() => void newSession())} xstyle={[st.onPhone, st.start]} />}
      </div>
      <MenuList xstyle={[st.list, !words && !commands && st.resting]} onScroll={(e) => {
        const { scrollTop, clientHeight, scrollHeight } = e.currentTarget;
        if (most < rows.length && scrollTop + clientHeight * 2 > scrollHeight) setMost(most + MOST);
      }}>{list}</MenuList>
      <MenuFoot xstyle={st.foot}>
        <MenuFootButton onClick={() => { if (focused) pick(focused); }}>{focused?.act ? "Run" : "Open"}</MenuFootButton>
        {ends && <MenuFootButton keys="Ctrl ↵" onClick={end}>{ends}</MenuFootButton>}
        {about && <MenuFootButton keys="→" onClick={() => enter()}>Actions</MenuFootButton>}
        {target && <MenuFootButton keys={vim && typing ? "" : "Esc"} onClick={back}>Back</MenuFootButton>}
        <span {...stylex.props(st.gap)} />
        {!commands && !scoped && !target && <MenuFootButton onClick={command} keys=">">Commands</MenuFootButton>}
      </MenuFoot>
    </MenuBox>
  );
});

const isHere = (h: Hit) => deskPath() === `/sessions/${h.session}` || deskPath() === `/issue/${h.issue?.slug}`;

const About = observer(function About({ of }: { of: Subject }) {
  return (
    <div {...stylex.props(st.subject)}>
      {of.kind === "issue" ? <StateIcon state={statusOf(of.slug) ?? "backlog"} size={12} /> : GLYPH.chat}
      <span {...stylex.props(st.subjectTitle)}>{of.title}</span>
    </div>
  );
});

export const SearchHost = observer(function SearchHost() {
  useEffect(() => { void catalog.load(); void picks.load(); void prime("/api/settings"); }, []); // so that the first / finds its chats at once
  return search.open ? createPortal(<SearchView />, document.body) : null;
});

const st = stylex.create({
  box: {
    display: "flex",
    flexDirection: "column",
    outlineStyle: "none",
    top: { default: "13vh", [media.phone]: 0 },
    bottom: { default: null, [media.phone]: 0 },
    width: { default: 720, [media.phone]: "100%" },
    maxWidth: { default: "calc(100vw - 32px)", [media.phone]: "none" },
    paddingBottom: { default: 0, [media.phone]: "max(env(safe-area-inset-bottom, 0px), env(keyboard-inset-height, 0px))" },
    borderWidth: { default: "0.5px", [media.phone]: 0 },
    borderRadius: { default: radius["--radius-panel"], [media.phone]: 0 },
    boxShadow: { default: shadow["--shadow-modal"], [media.phone]: "none" },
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
  subjectTitle: { overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" },
  head: {
    display: "flex",
    alignItems: "flex-start",
    gap: space["--space-8"],
    paddingTop: space["--space-6"],
    paddingInline: 18,
    paddingBottom: 0,
  },
  onPhone: { display: { default: "none", [media.phone]: "inline-grid" }, marginTop: space["--space-6"] },
  leave: { marginLeft: -6 },
  start: { marginRight: -6 },
  glass: { flex: "none", display: { default: "flex", [media.phone]: "none" }, marginTop: space["--space-12"], color: color["--text-tip"] },
  bar: {
    position: "relative",
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: "0%",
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
  offer: { display: "inline-flex", alignItems: "center", gap: space["--space-6"] },
  scopeIc: { display: "inline-flex", color: color["--text-3"] },
  list: {
    flexGrow: { default: null, [media.phone]: 1 },
    minHeight: { default: null, [media.phone]: 0 },
    maxHeight: { default: "min(560px, calc(87vh - 140px))", [media.phone]: "none" },
    margin: 0,
  },
  resting: { maxHeight: { default: "min(456px, calc(87vh - 140px))", [media.phone]: "none" } },
  unread: { fontWeight: type["--weight-semibold"] },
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
  foot: { display: { default: "flex", [media.touch]: "none" }, gap: space["--space-2"] },
  gap: { flex: 1 },
});
