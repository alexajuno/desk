// A chat's Changes, a tab of it (Half.tsx). From 4 to 17 Nov it sat beside the chat, in a right half ("wanna bring
// the changes tab to the right sidebar similar to diagrams and browser and all other things", the user, 4 Nov), until
// the chat's views went back to tabs in its head. "we have diff show while coding, allowing user to catches the
// problem early" (the user, 28 Oct). The lines are drawn as Linear Diffs draws them, measured on the demo on
// linear.app's Reviews page on 28 Oct: one number column, a tinted line with a coloured edge for what was added or
// deleted, and the counts in green and red.
import * as stylex from "@stylexjs/stylex";
import { compareStructural, observable, reaction, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { cloneElement, Fragment, type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";
import { usePage } from "../api/page";
import { dock } from "../store/dock";
import { BareButton } from "../ui/BareButton";
import { BarPill } from "../ui/BarPill";
import { CheckChip } from "../ui/CheckChip";
import { FilterField } from "../ui/FilterField";
import { CHEVRON, GLYPH, prGlyph } from "../ui/icons";
import { openMenu, toggled, type MenuItem } from "../ui/menu";
import { ShowLinesButton } from "../ui/ShowLinesButton";
import { cls, join, sx } from "../ui/sx";
import { toast } from "../ui/toast";
import { color, motion, part, radius, shadow, space, type } from "../ui/tokens.stylex";
import { TreeRow } from "../ui/TreeRow";
import { line as lineMarker } from "./diff.stylex";
import { openSession } from "./Dock";
import { ago, ask, LooseThread, ReviewBar, reviewOf, seatsOf, ThreadRow, threadsOf, toSession, type Placed } from "./Threads";
import { Button } from "../ui/Button";
import { composerArea, ComposerFoot, ComposerFrame, ComposerSpacer, ComposerText } from "../ui/Composer";
import { IconButton } from "../ui/IconButton";
import { enterSends } from "../lib/keys";

type Line = [kind: " " | "+" | "-", old: number | null, now: number | null, text: string];
export type FileDiff = { path: string; since?: FileDiff; threads?: Placed[]; was?: string; old?: string; blob?: string; gone?: true; added: number; deleted: number; binary?: true; cut?: true; length?: number; hunks: { header: string; lines: Line[] }[] };
type Commit = { sha: string; title: string; body: string; at: number; added: number; deleted: number };
type Shown = { added: number; deleted: number; files: FileDiff[] };
type Change = { id: string; name: string; branch: string | null; base: string; landed: boolean; pr: { number: number; url: string; state: string } | null; commits: Commit[]; reviewed: Record<string, string> } & Shown;

const UNCOMMITTED = "uncommitted";

// A file with more changed lines than this starts folded, so one big file doesn't bury the rest.
const OPEN_LINES = 400;
// How many hidden lines an arrow opens, as GitHub's do: the hunk you read stays in view.
const MORE_LINES = 20;
// Whole file draws a file at once only up to this many lines; a longer one opens 20 at a time. desk's longest file,
// pnpm-lock.yaml, has 3,799 (step 1.3, 4 Nov).
const WHOLE_LINES = 5000;

const ticks = observable.map<string, string | null>({}, { deep: false });
const blobOf = (f: FileDiff) => f.blob ?? "gone";
const reviewedAt = (change: Change, path: string) => {
  const key = `${change.id}\0${path}`;
  return ticks.has(key) ? ticks.get(key) : change.reviewed[path];
};

async function tick(session: string, change: Change, f: FileDiff, on: boolean, reload: () => Promise<void>) {
  const key = `${change.id}\0${f.path}`, whole = change.files.find((w) => w.path === f.path && w.blob === f.blob) ?? f;
  runInAction(() => ticks.set(key, on ? blobOf(f) : null));
  if (await ask(`/api/page/session/${session}/reviewed`, { change: change.id, path: f.path, old: whole.old ?? null, blob: f.blob ?? null, on })) await reload();
  runInAction(() => ticks.delete(key));
}

const ranges = observable.map<string, Shown>({}, { deep: false });

function useRange(session: string, view: View | undefined, data: unknown): Shown | null {
  const url = view?.from ? `/api/page/session/${session}/changes?${new URLSearchParams({ change: view.change, from: view.from, to: view.to! })}` : null;
  useEffect(() => {
    if (!url) return;
    let here = true;
    void fetch(url, { cache: "no-store" }).then(async (res) => {
      const shown = res.ok ? ((await res.json()) as Shown) : null;
      if (here) runInAction(() => void (shown ? ranges.set(url, shown) : chosen.delete(session)));
    }, () => {});
    return () => { here = false; };
  }, [url, data, session]);
  return url ? ranges.get(url) ?? null : null;
}

// Lines picked in a diff to comment on, as GitHub's + picks them: a click on a line's number picks the line, and
// a drag along the numbers or a shift-click picks a range ("line selection effect similar to github's", the user, 28
// Oct), the hunks' lines and those opened round them alike, inside the stretch of lines you can see that it started in:
// a row that still hides lines ends it (step 1.3, 4 Nov). from is the line where the pick started and to where it ends,
// either way round, by their keys (Row), so the pick stays on its lines while more open round it; drag holds while the
// mouse is down.
type Picked = { place: string; path: string; from: string; to: string; drag: boolean };
export const picked = observable.box<Picked | null>(null, { deep: false });

// What is typed in the box under the picked lines: kept while the pick grows, shrinks or moves, dropped with it.
const words = observable.box("");

// Esc drops the pick (Frame.tsx, and the box's own Esc), and what was typed for it.
export function dropPick(): boolean {
  if (!picked.get()) return false;
  runInAction(() => { picked.set(null); words.set(""); });
  return true;
}

// Where a line sits, by side and number, as a thread is held (the server's comments.ts): a deleted line by its old
// number, any other by its new. A thread shows under the line it ends on.
const sideOf = ([kind, old, now]: Line) => (kind === "-" ? `old:${old}` : `new:${now}`);

// The picked lines as a thread holds them: its first and last line by side and number, and the lines as a diff block's,
// which the message quotes to the session.
function pickOf(at: FileAt, lines: Line[]) {
  const [s0, n0] = sideOf(lines[0]).split(":"), [s1, n1] = sideOf(lines[lines.length - 1]).split(":");
  return { change: at.change, path: at.path, blob: at.blob, old: at.old, start_side: s0, start_line: Number(n0), side: s1, line: Number(n1),
    quote: lines.map((l) => l[0] + l[3]).join("\n") };
}

const rowAt = (target: EventTarget) => (target as Element).closest<HTMLTableRowElement>("tr[data-key]");
// Whether a line's row is in the same stretch of lines as the line a pick started on, in the same file's table.
const besides = (row: HTMLTableRowElement, from: string) =>
  row.closest("table")!.querySelector<HTMLElement>(`tr[data-key="${from}"]`)?.dataset.stretch === row.dataset.stretch;

// Where the mouse went down to pick. The box under the old pick goes as it does, and the rows under the mouse move up
// with it: the browser says the mouse is over another row though it has not moved, which grew a click into a pick of
// six lines (found on the test desk, 4 Nov). Only a mouse that moved drags.
let downAt = "";

function pickDown(e: React.MouseEvent, path: string) {
  const row = rowAt(e.target);
  if (e.button !== 0 || !row || !(e.target as Element).closest("tr[data-key] > td:first-child")) return;
  e.preventDefault(); // no text selection from the numbers
  downAt = `${e.clientX},${e.clientY}`;
  const place = row.closest<HTMLElement>("[data-place]")!.dataset.place!, key = row.dataset.key!;
  const p = picked.get();
  const extend = e.shiftKey && p && p.place === place && p.path === path && besides(row, p.from);
  runInAction(() => picked.set(extend ? { ...p, to: key, drag: true } : { place, path, from: key, to: key, drag: true }));
  addEventListener("mouseup", () => runInAction(() => { const q = picked.get(); if (q) picked.set({ ...q, drag: false }); }), { once: true });
}

function pickOver(e: React.MouseEvent, path: string) {
  const p = picked.get(), row = rowAt(e.target);
  if (!p?.drag || !row || `${e.clientX},${e.clientY}` === downAt || p.path !== path || row.closest<HTMLElement>("[data-place]")!.dataset.place !== p.place || !besides(row, p.from)) return;
  if (row.dataset.key !== p.to) runInAction(() => picked.set({ ...p, to: row.dataset.key! }));
}

// C on a line of a diff picks it and opens the box under it, as a click on its number does; on a line already picked it
// goes back into the box. Over Changes but off its lines it says how, rather than filing a new issue, which C does
// elsewhere (Frame.tsx). Selecting the code's text only copies it.
export function commentKey(): boolean {
  const row = document.querySelector<HTMLTableRowElement>(".changes tr[data-key]:hover");
  if (!row) return Boolean(document.querySelector(".changes:hover") && (toast("Point at a line to comment on it, or click its number"), true));
  const place = row.closest<HTMLElement>("[data-place]")!.dataset.place!, path = row.closest<HTMLElement>("[data-path]")!.dataset.path!;
  const key = row.dataset.key!;
  if (!row.classList.contains("picked")) runInAction(() => picked.set({ place, path, from: key, to: key, drag: false }));
  requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".diff-comment textarea")?.focus({ preventScroll: true }));
  return true;
}

export function Counts({ added, deleted, xstyle }: { added: number; deleted: number; xstyle?: stylex.StyleXStyles }) {
  return <span {...stylex.props(diff.counts, xstyle)}><span {...stylex.props(diff.added)}>+{added}</span><span {...stylex.props(diff.deleted)}>−{deleted}</span></span>;
}

type View = { change: string; from?: string; to?: string };
const chosen = observable.map<string, View>({}, { deep: false });
const folded = observable.set<string>();
// The file list beside the cards, which Linear's Files pill shows and hides.
const listed = observable.box(true);

const sought = observable.box<string | null>(null);

// A thread's lines in Changes, from its card in the chat: the thread scrolls into view, opened if it was resolved
// (Threads.tsx).
export function showThread(session: string, thread: string) {
  if (!document.querySelector(`.head-tabs[data-session="${session}"]`)) openSession(session); // from the Inbox, which has no tabs
  runInAction(() => { chosen.delete(session); sought.set(thread); dock.setTab(session, "changes"); });
  let tries = 0;
  const look = () => {
    const row = document.querySelector<HTMLElement>(`.changes [data-thread="${thread}"]`);
    if (row) { row.scrollIntoView({ block: "center" }); row.querySelector<HTMLElement>(".thread-resolved")?.click(); runInAction(() => sought.set(null)); }
    else if (++tries < 40) setTimeout(look, 100);
  };
  requestAnimationFrame(look);
}

type Section = { change: Change; place: string; tree: Folder; files: FileDiff[]; commits: Commit[] } & Pick<Shown, "added" | "deleted">;

const NOTHING: Shown = { added: 0, deleted: 0, files: [] };

function sectionOf(change: Change, view: View | undefined, range: Shown | null): Section {
  const from = change.commits.findIndex((c) => c.sha === view?.from), to = change.commits.findIndex((c) => c.sha === view?.to);
  const shown = from < 0 ? change : range ?? NOTHING;
  const tree = treeOf(shown.files);
  return { change, place: from < 0 ? change.id : `${change.id} ${view!.from}..${view!.to}`, tree, files: filesOf(tree), added: shown.added, deleted: shown.deleted,
    commits: from < 0 ? [] : change.commits.slice(from, to + 1) };
}

export const ChangesHalf = observer(function ChangesHalf({ session, taken }: { session: string; taken: number }) {
  const { data, error, reload } = usePage<{ changes: Change[] }>(`/api/page/session/${session}/changes`, taken, false);
  const picked = chosen.get(session), view = data?.changes.some((c) => c.id === picked?.change && (!picked.from || [picked.from, picked.to].every((sha) => c.commits.some((m) => m.sha === sha)))) ? picked : undefined;
  const range = useRange(session, view, data);
  if (!data) return <div {...stylex.props(s.half)}><p {...stylex.props(s.empty)}>{error ? "The changes could not be read." : "Reading the changes…"}</p></div>;
  if (!data.changes.length) return <div {...stylex.props(s.half)}><p {...stylex.props(s.empty)}>This chat has changed no code yet.</p></div>;
  const { changes } = data, many = changes.length > 1, ids = new Set(changes.map((c) => c.id));
  const sections = changes.filter((c) => !view || c.id === view.change).map((c) => sectionOf(c, view, range));
  const read = (x: Section, f: FileDiff) => {
    const blob = reviewedAt(x.change, f.path);
    return blob != null && (blob === blobOf(f) || (x.commits.length > 0 && blob === x.change.files.find((w) => w.path === f.path)?.blob));
  };
  const stale = (x: Section, f: FileDiff) => Boolean(f.since && reviewedAt(x.change, f.path) && !read(x, f));
  const all = sections.flatMap((x) => x.files.map((f) => read(x, f)));
  const walk = (by: 1 | -1) => {
    const stops = [undefined, ...changes.flatMap((c) => c.commits.map((m) => ({ change: c.id, from: m.sha, to: m.sha })))];
    const at = Math.max(0, stops.findIndex((v) => v && v.change === view?.change && v.from === view.from));
    const next = stops[(at + by + stops.length) % stops.length];
    runInAction(() => (next ? chosen.set(session, next) : chosen.delete(session)));
  };
  return (
    <div {...stylex.props(s.half)}>
      <div {...stylex.props(s.bar)}>
        <BarPill on={listed.get()} aria-pressed={listed.get()} title="Files" icon={GLYPH.files} count={all.length} xstyle={s.filesPill}
          onClick={() => runInAction(() => listed.set(!listed.get()))}>Files</BarPill>
        <CommitFilter session={session} changes={changes} view={view} />
        <BarPill round title="Previous commit" icon={GLYPH.up} onClick={() => walk(-1)} />
        <BarPill round title="Next commit" icon={GLYPH.down} onClick={() => walk(1)} />
        <span {...stylex.props(s.barAt)}>
          <ReviewBar session={session} changes={ids} />
          <span title="Files ticked Reviewed" {...stylex.props(s.reviewed, reviewOf(ids).pending.length > 0 && s.reviewedPending)}>{all.filter(Boolean).length} / {all.length} reviewed</span>
          <Counts added={sum(sections, "added")} deleted={sum(sections, "deleted")} xstyle={[s.barCounts, s.barSum]} />
        </span>
      </div>
      <div {...stylex.props(s.body)}>
        {listed.get() && <FileTree key={sections.map((x) => x.place).join()} sections={sections} done={read} stale={stale} />}
        <div key={`cards ${sections.map((x) => x.place).join()}`} {...sx("changes-half-scroll", s.scroll)}>
          <div {...sx("changes", s.sections)}>
            {sections.map((x) => {
              const key = `${session}\0${x.change.id}`, open = !folded.has(key);
              return (
                <section key={x.place} data-place={x.place} {...stylex.props(s.cards)}>
                  <ChangeHead x={x} open={open} tally={many && !view ? `${x.files.filter((f) => read(x, f)).length} / ${x.files.length}` : null}
                    fold={() => runInAction(() => void (open ? folded.add(key) : folded.delete(key)))} />
                  {open && x.commits.length > 0 && <CommitCard commits={x.commits} />}
                  {open && x.files.map((f) => (
                    <FileCard key={f.path} f={f} place={x.place} session={session} change={x.change} whole={!x.commits.length} reviewed={read(x, f)} stale={stale(x, f)} reload={reload} />
                  ))}
                  {open && !x.commits.length && <LeftThreads change={x.change} />}
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
});

const sum = (sections: Section[], key: "added" | "deleted") => sections.reduce((n, x) => n + x[key], 0);

function ChangeHead({ x: { change, added, deleted }, open, tally, fold }: { x: Section; open: boolean; tally: string | null; fold: () => void }) {
  const { name, branch, base, pr, landed } = change, into = landed ? "landed in" : "into";
  return (
    <div style={FILL} {...stylex.props(s.stick)}>
      <div {...stylex.props(s.change)}>
        <BareButton aria-expanded={open} title={branch ? `${name}: ${branch} ${into} ${base}` : `${name}: ${base}`} onClick={fold} xstyle={s.changeFold}>
          {tinted(CHEVRON, s.headGlyph, s.chev, open && s.chevOpen)}
          <span {...stylex.props(s.changeName)}>{name}</span>
          <span {...stylex.props(s.branch)}>{tinted(GLYPH.branch, s.headGlyph)}<span {...stylex.props(s.branchName)}>{branch ?? base}</span></span>
          {branch && <span {...stylex.props(s.into)}>{into} <span {...stylex.props(s.intoName)}>{base}</span></span>}
        </BareButton>
        {pr && <a href={pr.url} target="_blank" rel="noreferrer" title={`Pull request ${pr.number}, ${pr.state}`} {...stylex.props(s.pr)}>{prGlyph(pr.state)}#{pr.number}</a>}
        {tally && <span title="Files ticked Reviewed" {...stylex.props(s.tally)}>{tally}</span>}
        {tally && <Counts added={added} deleted={deleted} xstyle={[s.barCounts, s.barSum]} />}
      </div>
    </div>
  );
}

const unwrapped = (text: string) => text.replace(/([^\n])\n(?=[^\n\-*\s])/g, "$1 ");

function CommitCard({ commits }: { commits: Commit[] }) {
  const one = commits.length === 1 ? commits[0] : null;
  return (
    <div {...stylex.props(s.commit)}>
      {commits.map((c) => (
        <div key={c.sha} {...stylex.props(s.commitHead)}>
          {tinted(GLYPH.commit, s.headGlyph)}
          <span {...stylex.props(s.commitTitle, !one && s.commitOne)}>{c.title}</span>
          {c.sha !== UNCOMMITTED && <span {...stylex.props(s.sha)}>{c.sha.slice(0, 8)}</span>}
          {c.sha !== UNCOMMITTED && <span {...stylex.props(s.when)}>{ago(c.at)}</span>}
        </div>
      ))}
      {one?.body && <div {...stylex.props(s.commitBody)}>{unwrapped(one.body)}</div>}
    </div>
  );
}

const CommitFilter = observer(function CommitFilter({ session, changes, view }: { session: string; changes: Change[]; view: View | undefined }) {
  const pick = (to: View | undefined) => runInAction(() => void (to ? chosen.set(session, to) : chosen.delete(session)));
  const many = changes.length > 1, change = changes.find((c) => c.id === view?.change);
  const span = (c: Change): [number, number] => {
    const now = chosen.get(session);
    return now?.change === c.id && now.from ? [c.commits.findIndex((m) => m.sha === now.from), c.commits.findIndex((m) => m.sha === now.to)] : [-1, -1];
  };
  const toggle = (c: Change, n: number) => {
    const [a, b] = span(c);
    const [from, to] = a < 0 ? [n, n] : n < a ? [n, b] : n > b ? [a, n] : n === a ? [a + 1, b] : [a, n - 1];
    pick(from > to ? undefined : { change: c.id, from: c.commits[from].sha, to: c.commits[to].sha });
  };
  const total = changes.reduce((n, c) => n + c.commits.length, 0);
  const items = (): MenuItem[] => [
    { label: "All commits", hint: total, current: !chosen.get(session), run: () => pick(undefined), group: 0 },
    ...changes.flatMap((c, g): MenuItem[] => {
      const [a, b] = span(c), now = chosen.get(session);
      return [
        ...(many ? [{ label: c.name, icon: GLYPH.branch, hint: c.commits.length, current: now?.change === c.id && !now.from, run: () => pick({ change: c.id }), group: g + 1 }] : []),
        ...c.commits.map((m, n) => ({ label: m.title, hint: `+${m.added} −${m.deleted}`, checked: a >= 0 && n >= a && n <= b, toggle: () => toggle(c, n),
          run: () => pick({ change: c.id, from: m.sha, to: m.sha }), group: g + 1 })),
      ];
    }),
  ];
  const [a, b] = change ? span(change) : [-1, -1];
  return (
    <BarPill title="Pick a repo or commits" icon={GLYPH.commit} xstyle={s.stepPick} count={!view ? total : a < 0 ? change!.commits.length : undefined}
      onClick={(e) => { if (!toggled(e.currentTarget)) openMenu({ anchor: e.currentTarget, items, className: "changes-filter" }); }}>
      <span {...stylex.props(s.stepTitle)}>{!view ? "All commits" : a < 0 ? change!.name : a === b ? change!.commits[a].title : `${b - a + 1} commits of ${change!.name}`}</span>
    </BarPill>
  );
});

// The files beside the cards as a tree of their folders, as an editor's file tree is: "currently diff are not organized
// in dir tree. looks at it, it's a total mess" (the user). A folder holding one folder and no file shares its row, so the
// tree is no deeper than the branch; a plain line runs down an open folder, not the Steps tab's elbows, which on every
// row of a long list would be noise ("plain line is good", the user). A folder whose files are all ticked Reviewed folds
// until clicked, so what is left to read stays open. The file whose card is being read is lit, and its folder while
// folded; a click brings a card into view.
type Folder = { name: string; path: string; folders: Folder[]; files: FileDiff[] };
const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }) || (a < b ? -1 : a > b ? 1 : 0);

// Folders first, then files, each by name.
function treeOf(files: FileDiff[]): Folder {
  const root: Folder = { name: "", path: "", folders: [], files: [] };
  for (const f of files) {
    const parts = f.path.split("/");
    let at = root;
    for (let n = 1; n < parts.length; n++) {
      const path = parts.slice(0, n).join("/");
      let next = at.folders.find((d) => d.path === path);
      if (!next) at.folders.push((next = { name: parts[n - 1], path, folders: [], files: [] }));
      at = next;
    }
    at.files.push(f);
  }
  const tidy = (d: Folder): Folder => {
    while (d !== root && !d.files.length && d.folders.length === 1) d = { ...d.folders[0], name: `${d.name}/${d.folders[0].name}` };
    return { ...d, folders: d.folders.map(tidy).sort((a, b) => byName(a.name, b.name)),
      files: [...d.files].sort((a, b) => byName(baseName(a.path), baseName(b.path))) };
  };
  return tidy(root);
}

const filesOf = (d: Folder): FileDiff[] => [...d.folders.flatMap(filesOf), ...d.files];

const keyOf = (x: Section, path: string) => `${x.change.id}\0${path}`;

const FileTree = observer(function FileTree({ sections, done, stale }: { sections: Section[]; done: (x: Section, f: FileDiff) => boolean; stale: (x: Section, f: FileDiff) => boolean }) {
  const [query, setQuery] = useState(""), [at, setAt] = useState<string | null>(null);
  const [folds, setFolds] = useState<Record<string, boolean>>({}); // folded by a click, true, or opened, false
  const nav = useRef<HTMLElement>(null), list = useRef<HTMLDivElement>(null), chose = useRef<string | null>(null);
  const q = query.trim().toLowerCase();
  // The card being read is the last whose top has passed the top of the cards' view; once they can scroll no further,
  // the one a click brought into view, which may never reach the top.
  useEffect(() => {
    const box = nav.current?.parentElement?.querySelector<HTMLElement>(".changes-half-scroll");
    if (!box) return;
    let frame = 0;
    const follow = () => {
      frame = 0;
      const top = box.getBoundingClientRect().top + 80, end = box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
      let path: string | null = null;
      for (const card of box.querySelectorAll<HTMLElement>(".change-file")) {
        if (path && card.getBoundingClientRect().top > top) break;
        path = card.dataset.file!;
      }
      if (end && chose.current) path = chose.current;
      else chose.current = null;
      setAt(path);
    };
    const on = () => { frame ||= requestAnimationFrame(follow); };
    follow();
    box.addEventListener("scroll", on, { passive: true });
    return () => { box.removeEventListener("scroll", on); cancelAnimationFrame(frame); };
  }, [sections.map((x) => x.place).join()]);
  // The lit row stays in view of the list, which scrolls by itself.
  useEffect(() => {
    const box = list.current, row = box?.querySelector<HTMLElement>(".changes-tree-on");
    if (!box || !row) return;
    const b = box.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (r.top < b.top) box.scrollTop -= b.top - r.top + 8;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom + 8;
  }, [at]);
  const go = (x: Section, path: string) => {
    const key = keyOf(x, path);
    chose.current = key;
    setAt(key);
    runInAction(() => folded.forEach((f) => { if (f.endsWith(`\0${x.change.id}`)) folded.delete(f); }));
    requestAnimationFrame(() => [...(nav.current?.parentElement?.querySelectorAll<HTMLElement>(".change-file") ?? [])].find((c) => c.dataset.file === key)?.scrollIntoView({ block: "start" }));
  };
  const foldable = (key: string, name: string, title: string, all: FileDiff[], x: Section, nested: boolean, inside: () => ReactNode, top = false) => {
    const read = all.every((f) => done(x, f)), open = Boolean(q) || !(folds[key] ?? read), lit = !open && all.some((f) => keyOf(x, f.path) === at);
    return (
      <li key={key}>
        <TreeRow on={lit} nested={nested} xstyle={top && s.treeRepo} hook={lit ? "changes-tree-on" : undefined} aria-expanded={open} title={title} onClick={() => setFolds({ ...folds, [key]: open })}>
          <span {...stylex.props(s.treeIcon, s.treeIconFolder)}>{tinted(CHEVRON, s.chev, open && s.chevOpen)}</span>
          <span {...stylex.props(s.treeName, top ? s.treeNameRepo : s.treeNameFolder, read && s.treeNameRead)}>{name}</span>
          {!open && all.some((f) => stale(x, f)) && <StaleDot />}
          {!open && (read ? <span title="All reviewed" {...stylex.props(s.treeEnd, s.treeEndRead)}>{GLYPH.check}</span>
            : <span {...stylex.props(s.treeEnd)}>{all.length}</span>)}
        </TreeRow>
        {open && inside()}
      </li>
    );
  };
  const rows = (x: Section, d: Folder, nested: boolean): ReactNode => (
    <ul {...stylex.props(s.tree, nested && s.treeNested)}>
      {d.folders.map((sub) => foldable(keyOf(x, sub.path), sub.name, sub.path, filesOf(sub), x, nested, () => rows(x, sub, true)))}
      {d.files.map((f) => {
        const on = at === keyOf(x, f.path), read = done(x, f);
        return (
          <li key={f.path}>
            <TreeRow on={on} nested={nested} hook={on ? "changes-tree-on" : undefined} title={f.gone ? `${f.path}, deleted` : f.path} onClick={() => go(x, f.path)}>
              <span {...stylex.props(s.treeIcon, read && s.treeIconRead)}>{read ? GLYPH.check : GLYPH.file}</span>
              <span {...stylex.props(s.treeName, read && s.treeNameRead, f.gone && s.treeNameGone)}>{baseName(f.path)}</span>
              {stale(x, f) && <StaleDot />}
            </TreeRow>
          </li>
        );
      })}
    </ul>
  );
  const trees = sections.map((x) => ({ x, tree: q ? treeOf(x.files.filter((f) => f.path.toLowerCase().includes(q))) : x.tree })).filter(({ tree }) => filesOf(tree).length);
  return (
    <nav ref={nav} aria-label="Files" {...stylex.props(s.files)}>
      <FilterField icon={GLYPH.search} xstyle={s.filter} placeholder="Filter files…" value={query} spellCheck={false}
        onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setQuery(""); (e.target as HTMLElement).blur(); } }} />
      <div ref={list} {...stylex.props(s.treeScroll)}>
        {sections.length < 2 ? trees.map(({ x, tree }) => <Fragment key={x.place}>{rows(x, tree, false)}</Fragment>)
          : <ul {...stylex.props(s.tree, s.treeRepos)}>{trees.map(({ x, tree }) => foldable(x.change.id, x.change.name, x.change.name, filesOf(tree), x, false, () => rows(x, tree, false), true))}</ul>}
      </div>
    </nav>
  );
});

const StaleDot = () => <span title="Modified after review" {...stylex.props(s.staleDot)} />;

// A file's card, as Linear's: its icon, name and folder, how much it changed, then its lines.
// Reviewed, as Linear's, folds the file, and unticking opens it again; a file ticked starts folded.
const FileCard = observer(function FileCard({ f: whole0, place, session, change, whole: all, reviewed, stale, reload }: { f: FileDiff; place: string; session: string; change: Change; whole: boolean; reviewed: boolean; stale: boolean; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(!reviewed && whole0.added + whole0.deleted <= OPEN_LINES), [full, setFull] = useState(false);
  const since = stale && !full, f = since ? whole0.since! : whole0, at: FileAt = { session, change: change.id, path: f.path, blob: f.blob ?? null, old: f.old ?? null, since };
  const runs = f.length && !f.cut ? hiddenRuns(f, f.length) : null; // none to open with no length, or past the cut
  // Whole file, on a file that hides lines and is short enough to draw at once: lit while none is hidden, by it or by
  // the arrows, and pressed then it folds the file back to its changes alone.
  const canWhole = Boolean(runs && f.length! <= WHOLE_LINES && runs.some((r) => r.to >= r.from));
  const whole = canWhole && hiddenLeft(at, runs!) === 0;
  const slash = f.path.lastIndexOf("/");
  const rows = rowsOf(f, at, runs);
  const p = picked.get(), lit = p && p.place === place && p.path === f.path ? litOf(p, rows) : null;
  const { threads, loose } = seatsOf(change.id, f, new Set(rows.flatMap((r) => (r.t === "line" ? [sideOf(r.line)] : []))), all);
  const seeking = sought.get(), wanted = Boolean(seeking && (loose.some((l) => l.t.id === seeking) || [...threads.values()].flat().some((t) => t.id === seeking)));
  useEffect(() => { if (wanted) setOpen(true); }, [wanted]);
  return (
    <div data-path={f.path} data-file={`${at.change}\0${f.path}`} {...sx("change-file", s.card)}>
      <div {...stylex.props(s.head, open && s.headOpen)}>
        <BareButton aria-expanded={open} onClick={() => setOpen(!open)} xstyle={s.fold}>
          {tinted(GLYPH.file, s.headGlyph)}
          <span {...stylex.props(s.fileName, slash < 0 && !f.was && s.nameAlone)}>{f.path.slice(slash + 1)}</span>
          <span {...stylex.props(s.fileDir)}>{f.was ? `from ${f.was}` : f.path.slice(0, slash + 1)}</span>
          <Counts added={f.added} deleted={f.deleted} />
        </BareButton>
        {stale && <span {...stylex.props(s.stale)}><StaleDot />Modified after review<Button size="sm" variant="ghost" type="button" xstyle={s.staleSwitch} title={full ? "Show only what changed since you reviewed it" : "Show everything the branch changed in it"}
          onClick={() => { setOpen(true); setFull(!full); dropPick(); }}>{full ? "Since review" : "Full diff"}</Button></span>}
        <CheckChip on={reviewed} change={(on) => { void tick(session, change, whole0, on, reload); setFull(false); setOpen(!on); }}
          title={reviewed ? "Reviewed: untick when it needs reading again" : "Tick once you have read it"}>Reviewed</CheckChip>
        {canWhole && (
          <IconButton size="sm" on={whole} type="button" xstyle={s.wholeFile} aria-pressed={whole}
            label={whole ? "Changes only" : "Whole file"} onClick={() => { setOpen(true); if (whole) foldBack(at); else void openWhole(at, runs!); }}
            icon={tinted(GLYPH.wholeFile, s.headGlyph)} />
        )}
      </div>
      {open && loose.length > 0 && <div {...stylex.props(s.outdated)}>{loose.map((l) => <LooseThread key={l.t.id} {...l} />)}</div>}
      {open && (f.binary ? <p {...stylex.props(s.quiet)}>A binary file: no lines to show.</p>
        : !f.hunks.length && !whole ? <p {...stylex.props(s.quiet)}>{f.was ? "Moved, unchanged." : "No lines changed."}</p>
        : (
          <table onMouseDown={(e) => pickDown(e, f.path)} onMouseOver={(e) => pickOver(e, f.path)} {...sx("diff", diff.table, s.lines)}>
            <colgroup><col {...stylex.props(diff.col)} /><col /></colgroup>
            <tbody>
              {rows.map((r, n) => r.t === "gap" ? <Gap key={r.key} at={at} k={r.k} last={r.last} left={r.left} header={r.header} />
                : r.t === "head" ? <tr key={r.key}><td colSpan={2} {...stylex.props(diff.td, s.hunk)}>{r.header || " "}</td></tr>
                : (
                  <Fragment key={r.key}>
                    <LineRow r={r} picked={Boolean(lit && n >= lit[0] && n <= lit[1])} />
                    {(threads.get(sideOf(r.line)) ?? []).map((t) => <ThreadRow key={t.id} t={t} />)}
                    {lit && n === lit[1] && !p!.drag && <CommentBox at={at} lines={rows.slice(lit[0], lit[1] + 1).flatMap((l) => (l.t === "line" ? [l.line] : []))} />}
                  </Fragment>
                ))}
            </tbody>
          </table>
        ))}
      {open && f.cut && <p {...stylex.props(s.quiet)}>The rest of this file is cut: it changed too many lines to draw.</p>}
    </div>
  );
});

const LeftThreads = observer(function LeftThreads({ change }: { change: Change }) {
  const held = new Set(change.files.flatMap((f) => (f.threads ?? []).map((p) => p.id))), paths = new Set(change.files.map((f) => f.path));
  const left = threadsOf(change.id).filter((t) => !held.has(t.id) && !paths.has(t.path));
  return [...new Set(left.map((t) => t.path))].map((path) => (
    <div key={path} {...stylex.props(s.card)}>
      <div {...stylex.props(s.head, s.headOpen)}>
        <span {...stylex.props(s.fold, s.foldStill)}>
          {tinted(GLYPH.file, s.headGlyph)}
          <span {...stylex.props(s.fileName, !path.includes("/") && s.nameAlone)}>{baseName(path)}</span>
          <span {...stylex.props(s.fileDir)}>{path.slice(0, path.length - baseName(path).length)}</span>
        </span>
        <span {...stylex.props(s.unchanged)}>No longer changed</span>
      </div>
      <div {...stylex.props(s.outdated, s.left)}>{left.filter((t) => t.path === path).map((t) => <LooseThread key={t.id} t={t} outdated />)}</div>
    </div>
  ));
});

type FileAt = { session: string; change: string; path: string; blob: string | null; old: string | null; since: boolean };
const fileKey = ({ change, path, blob, since }: FileAt) => `${change}\0${path}\0${blob}\0${since}`;

// The runs of lines a file's hunks leave out, in the file's numbers: one above each hunk, then one
// under the last, down to the file's end. A run can be empty, as above a hunk that starts on line 1.
type Run = { from: number; to: number };
function hiddenRuns(f: FileDiff, length: number): Run[] {
  const runs: Run[] = [];
  let end = 0;
  for (const h of f.hunks) {
    const nows = h.lines.flatMap(([, , now]) => (now === null ? [] : [now]));
    runs.push({ from: end + 1, to: (nows[0] ?? end + 1) - 1 });
    end = nows[nows.length - 1] ?? end;
  }
  runs.push({ from: end + 1, to: length });
  return runs;
}

// A file's lines, read the first time one of its hidden lines opens, and what
// is open of each of its runs: so many lines from the run's top, under the hunk above, and from its bottom, over the hunk
// below. Both stay while the chat does, and go when you leave it, so each visit
// starts on the changes alone.
type Opened = { top: number; bottom: number };
const read = observable.map<string, string[]>({}, { deep: false });
const opened = observable.map<string, Opened[]>({}, { deep: false });
reaction(() => [dock.session, dock.center], () => runInAction(() => { read.clear(); opened.clear(); folded.clear(); }), { equals: compareStructural });

const asking = new Map<string, Promise<string[] | null>>();

function readFile(at: FileAt): Promise<string[] | null> {
  const key = fileKey(at), had = read.get(key);
  if (had) return Promise.resolve(had);
  let got = asking.get(key);
  if (!got) {
    got = fetch(`/api/page/session/${at.session}/changes/file?${new URLSearchParams({ change: at.change, blob: at.blob ?? "" })}`, { cache: "no-store" })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.detail ?? `desk answered ${r.status}`);
        return (body as { lines: string[] }).lines;
      })
      .then((lines) => { runInAction(() => read.set(key, lines)); return lines; },
        (e: Error) => { toast(`Could not read ${at.path}: ${e.message}`); return null; })
      .finally(() => asking.delete(key));
    asking.set(key, got);
  }
  return got;
}

async function openRun(at: FileAt, k: number, more: Partial<Opened>) {
  if (!(await readFile(at))) return;
  const key = fileKey(at);
  runInAction(() => {
    const all = [...(opened.get(key) ?? [])], was = all[k] ?? { top: 0, bottom: 0 };
    all[k] = { top: was.top + (more.top ?? 0), bottom: was.bottom + (more.bottom ?? 0) };
    opened.set(key, all);
  });
}

// How many of a file's lines its runs still hide: all of them until the file is read.
function hiddenLeft(at: FileAt, runs: Run[]): number {
  const o = read.get(fileKey(at)) && opened.get(fileKey(at));
  return runs.reduce((n, r, k) => n + Math.max(0, r.to - r.from + 1 - (o?.[k] ? o[k].top + o[k].bottom : 0)), 0);
}

// Whole file opens every run at once; pressed again it folds them all back, the ones the arrows opened too.
async function openWhole(at: FileAt, runs: Run[]) {
  if (!(await readFile(at))) return;
  runInAction(() => opened.set(fileKey(at), runs.map((r) => ({ top: Math.max(0, r.to - r.from + 1), bottom: 0 }))));
}

function foldBack(at: FileAt) {
  runInAction(() => opened.delete(fileKey(at)));
}

// What a file's table draws, top to bottom: its lines, the hunks' and those opened round them, and between them the rows
// that still hide lines (Gap), or, where none can open, each hunk's dim row holding the function it is in. Each line has
// a key that stays while more lines open round it, its hunk's place in the diff or its number in the file once opened,
// and the stretch of lines it is in, which a row between ends: a pick stays inside one.
type LineAt = { t: "line"; key: string; line: Line; stretch: number; open: boolean };
type Row = LineAt | { t: "gap"; key: string; k: number; last: boolean; left: number; header: string } | { t: "head"; key: string; header: string };

function rowsOf(f: FileDiff, at: FileAt, runs: Run[] | null): Row[] {
  const rows: Row[] = [], lines = read.get(fileKey(at)), o = lines ? opened.get(fileKey(at)) : undefined;
  let stretch = 0;
  // An opened line reads as the unchanged lines round it, and is quoted as one, by its number in the file.
  const shown = (from: number, to: number) => {
    for (let n = from; n <= to; n++) rows.push({ t: "line", key: `o${n}`, line: [" ", null, n, lines![n - 1] ?? ""], stretch, open: true });
  };
  const hidden = (k: number, header: string) => {
    const r = runs![k], size = r.to - r.from + 1;
    if (size <= 0) return;
    const top = Math.min(o?.[k]?.top ?? 0, size), bottom = Math.min(o?.[k]?.bottom ?? 0, size - top), left = size - top - bottom;
    shown(r.from, r.from + top - 1);
    if (left > 0) {
      rows.push({ t: "gap", key: `g${k}`, k, last: k === runs!.length - 1, left, header });
      stretch++;
    }
    shown(r.to - bottom + 1, r.to);
  };
  f.hunks.forEach((h, n) => {
    if (runs) hidden(n, h.header);
    else {
      rows.push({ t: "head", key: `d${n}`, header: h.header });
      stretch++;
    }
    h.lines.forEach((line, i) => rows.push({ t: "line", key: `h${n}.${i}`, line, stretch, open: false }));
  });
  if (runs) hidden(runs.length - 1, "");
  return rows;
}

// Where a pick lies in its file's rows, its first and last line, while both show in one stretch of lines: none once
// Whole file folds back the lines it ran across.
function litOf(p: Picked, rows: Row[]): [number, number] | null {
  const a = rows.findIndex((r) => r.key === p.from), b = rows.findIndex((r) => r.key === p.to);
  if (a < 0 || b < 0 || (rows[a] as LineAt).stretch !== (rows[b] as LineAt).stretch) return null;
  return [Math.min(a, b), Math.max(a, b)];
}

// A row of hidden lines, drawn as Linear's, "14 unchanged lines" across the middle with the function it is in on hover,
// and opened as GitHub opens them (step 1.3 of the issue "Read code inside desk", 4 Nov: "how about
// nav between code and expand the code"): arrows in the number column, the function the hunk below is in, and how many
// lines it hides. ↓ opens 20 under the hunk above, ↑ 20 over the hunk below, and ↕ the rest once 20 or fewer are left;
// above the first hunk there is only ↑, under the last only ↓. Once none is hidden the row goes, and the hunks round it
// read as one stretch of lines.
function Gap({ at, k, last, left, header }: { at: FileAt; k: number; last: boolean; left: number; header: string }) {
  const arrow = (icon: React.ReactNode, title: string, more: Partial<Opened>) => (
    <ShowLinesButton title={title} onClick={() => void openRun(at, k, more)}>{icon}</ShowLinesButton>
  );
  const lineWord = left === 1 ? "line" : "lines";
  return (
    <tr>
      <td {...stylex.props(diff.td, s.gap, s.gapArrows)}>
        {left <= MORE_LINES ? arrow(GLYPH.openAll, `Show the ${left} unchanged ${lineWord}`, k === 0 ? { bottom: left } : { top: left }) : (
          <>
            {k > 0 && arrow(GLYPH.openDown, `Show ${MORE_LINES} more lines down`, { top: MORE_LINES })}
            {!last && arrow(GLYPH.openUp, `Show ${MORE_LINES} more lines up`, { bottom: MORE_LINES })}
          </>
        )}
      </td>
      <td title={header || undefined} {...stylex.props(diff.td, s.gap, s.gapLine)}><span {...stylex.props(s.gapCount)}>{left} unchanged {lineWord}</span></td>
    </tr>
  );
}

// A line of the file's table, lit while picked, its key and stretch on its row for the pick's mouse (pickDown).
function LineRow({ r: { key, line: [kind, old, now, text], stretch }, picked }: { r: LineAt; picked: boolean }) {
  const look = stylex.props(kind === "+" && diff.add, kind === "-" && diff.del, lineMarker);
  return (
    <tr data-key={key} data-stretch={stretch} data-no={kind === "-" ? old! : now!} data-kind={kind}
      className={join(picked && "picked", look.className)} style={look.style}>
      <td {...stylex.props(diff.td, diff.no, kind === "+" && diff.noAdd, kind === "-" && diff.noDel, s.noLive, picked && diff.picked, picked && s.noPicked)}>{kind === "-" ? old : now}</td>
      <td {...stylex.props(diff.td, diff.code, picked && diff.picked)}>{text || " "}</td>
    </tr>
  );
}

// The box under the picked lines: desk's own reply box, where GitHub opens its comment box (the user's pick of three
// mockups, 28 Oct). Enter adds the comment to your review, where it waits on its lines, Pending, until Submit review
// sends them all as one message; Ctrl Enter sends it to the session at once, as the box did before threads (desk issue
// "Comments stay on their diff lines, as GitHub's threads", step 2, 16 Nov). Either way it stays on its lines.
const CommentBox = observer(function CommentBox({ at, lines }: { at: FileAt; lines: Line[] }) {
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  const text = words.get();
  async function keep(send: boolean) {
    if (!text.trim()) return;
    const r = await ask<{ message: string | null; to: string }>(`/api/page/session/${at.session}/comments`, { ...pickOf(at, lines), body: text.trim(), send });
    if (!r) return;
    dropPick();
    if (send && (await toSession(r.to, r.message))) toast("Sent to the chat");
  }
  return (
    <tr className="diff-comment">
      <td colSpan={2} {...stylex.props(diff.td, s.comment)}>
        <ComposerFrame inline>
          <ComposerText>
            <textarea ref={box} rows={1} spellCheck={false} placeholder="Leave a comment…" value={text} {...stylex.props(composerArea.area, cm.area)}
              onChange={(e) => runInAction(() => words.set(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && enterSends(e) && !e.nativeEvent.isComposing) { e.preventDefault(); void keep(e.ctrlKey || e.metaKey); }
                else if (e.key === "Escape") { e.stopPropagation(); dropPick(); } // before Frame's Esc, which only leaves the box
              }} />
          </ComposerText>
          <ComposerFoot>
            <ComposerSpacer />
            <Button type="button" xstyle={cm.sendNow} disabled={!text.trim()} onClick={() => void keep(true)}>
              Send now <span {...stylex.props(cm.key)}>Ctrl Enter</span>
            </Button>
            <Button type="button" variant="primary" disabled={!text.trim()} onClick={() => void keep(false)}>
              Add to review <span {...stylex.props(cm.key)}>Enter</span>
            </Button>
          </ComposerFoot>
        </ComposerFrame>
      </td>
    </tr>
  );
});

const FILL = { background: "var(--panel-fill)" };

const tinted = (node: ReactElement<{ className?: string }>, ...styles: (stylex.StyleXStyles | false)[]) =>
  cloneElement(node, { className: join(node.props.className, cls(...styles)) });

export const diff = stylex.create({
  counts: {
    display: "inline-flex",
    gap: space["--space-4"],
    fontFamily: type["--font"],
    fontSize: 11,
    fontWeight: 400,
    lineHeight: "normal",
    fontVariantNumeric: "tabular-nums",
  },
  added: { color: color["--diff-add-text"] },
  deleted: { color: color["--diff-del-text"] },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    tableLayout: "fixed",
    fontFamily: type["--mono"],
    fontSize: type["--font-size-sm"],
    fontWeight: 400,
    lineHeight: "20.8px",
    fontVariantLigatures: "none",
  },
  col: { width: 48 },
  td: { padding: 0, verticalAlign: "top" },
  no: {
    boxSizing: "border-box",
    width: 48,
    paddingRight: space["--space-16"],
    borderLeftWidth: 1,
    borderLeftStyle: "solid",
    borderLeftColor: "transparent",
    position: "relative",
    textAlign: "right",
    color: color["--diff-line-no"],
    userSelect: "none",
    cursor: "pointer",
  },
  noAdd: { borderLeftColor: color["--diff-add-edge"] },
  noDel: { borderLeftColor: color["--diff-del-edge"] },
  code: { paddingRight: space["--space-12"], whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: color["--text-2"] },
  add: { backgroundColor: color["--diff-add-bg"] },
  del: { backgroundColor: color["--diff-del-bg"] },
  picked: { backgroundImage: `linear-gradient(${color["--diff-pick-bg"]}, ${color["--diff-pick-bg"]})` },
});

const s = stylex.create({
  half: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column", containerName: "changes", containerType: "inline-size" },
  empty: { marginBlock: 48, marginInline: space["--space-12"], textAlign: "center", fontSize: type["--font-size-sm"], color: color["--text-3"] },
  bar: {
    position: "relative",
    flex: "none",
    display: "flex",
    alignItems: "center",
    gap: space["--space-6"],
    minWidth: 0,
    height: 44,
    paddingBlock: 0,
    paddingInline: 20,
  },
  filesPill: { display: { default: "inline-flex", "@container changes (max-width: 700px)": "none" } },
  stepPick: { flex: "0 1 auto", minWidth: 0, maxWidth: 340 },
  stepTitle: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
  barAt: {
    flex: "none",
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    marginLeft: "auto",
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    color: color["--text-3"],
  },
  reviewed: { whiteSpace: "nowrap" },
  reviewedPending: { display: { default: "inline", "@container changes (max-width: 560px)": "none" } },
  barCounts: { fontSize: type["--font-size-xs"] },
  body: { flex: 1, minHeight: 0, display: "flex", gap: space["--space-12"], paddingLeft: 20 },
  scroll: { flex: 1, minWidth: 0, overflowY: "auto", paddingTop: 0, paddingRight: 20, paddingBottom: 20, paddingLeft: 0 },
  files: {
    flex: "none",
    display: { default: "flex", "@container changes (max-width: 700px)": "none" },
    flexDirection: "column",
    width: 236,
    minHeight: 0,
    paddingTop: space["--space-4"],
    paddingInline: 0,
    paddingBottom: 20,
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
  },
  filter: { marginBottom: space["--space-6"] },
  treeScroll: { flex: 1, minHeight: 0, overflowY: "auto", scrollbarWidth: "none" },
  tree: { display: "flex", flexDirection: "column", gap: 1, margin: 0, padding: 0, listStyleType: "none" },
  treeNested: { marginTop: 1, marginLeft: 13, borderLeftWidth: 1, borderLeftStyle: "solid", borderLeftColor: color["--border-2"] },
  treeIcon: { flex: "none", display: "grid", placeItems: "center", width: 16, height: 16, color: color["--text-3"] },
  treeIconFolder: { color: color["--text-4"] },
  treeIconRead: { color: color["--accent"] },
  chev: { transitionProperty: "transform", transitionDuration: motion["--duration-state"], transitionTimingFunction: "ease" },
  chevOpen: { transform: "rotate(90deg)" },
  treeRepos: { gap: space["--space-8"] },
  treeRepo: { marginBottom: 1, borderRadius: part["--group-radius"], backgroundColor: { default: color["--group-bg"], ":hover": color["--bg-hover"] } },
  treeNameRepo: { fontWeight: type["--weight-medium"], color: color["--text-1"] },
  treeName: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
  treeNameFolder: { color: color["--text-2"] },
  treeNameRead: { color: color["--text-3"] },
  treeNameGone: { color: color["--text-3"], textDecorationLine: "line-through", textDecorationColor: color["--text-4"] },
  treeEnd: { flex: "none", display: "grid", color: color["--text-4"] },
  treeEndRead: { color: color["--accent"] },
  sections: { display: "flex", flexDirection: "column", gap: space["--space-24"] },
  cards: { minWidth: 0, display: "flex", flexDirection: "column", gap: space["--space-12"] },
  stick: { position: "sticky", top: 0, zIndex: 2, marginBottom: `calc(-1 * ${space["--space-4"]})`, paddingBottom: space["--space-4"] },
  change: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-12"],
    height: part["--group-height"],
    paddingRight: space["--space-12"],
    borderRadius: part["--group-radius"],
    backgroundColor: color["--group-bg"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    color: color["--text-3"],
  },
  changeFold: { flex: 1, minWidth: 0, alignSelf: "stretch", gap: space["--space-8"], paddingLeft: space["--space-12"] },
  changeName: { flex: "none", fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], color: color["--text-1"] },
  branch: { flex: "0 1 auto", minWidth: 0, display: "flex", alignItems: "center", gap: space["--space-4"], marginLeft: space["--space-4"], color: color["--text-2"] },
  branchName: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
  into: { flex: "0 3 auto", minWidth: 0, display: { default: "block", "@container changes (max-width: 560px)": "none" }, overflow: "hidden", textOverflow: "ellipsis", color: color["--text-4"] },
  intoName: { color: color["--text-3"] },
  pr: { flex: "none", display: "flex", alignItems: "center", gap: space["--space-4"], color: { default: color["--text-3"], ":hover": color["--text-1"] }, textDecorationLine: "none", fontVariantNumeric: "tabular-nums" },
  wholeFile: { display: { default: "inline-grid", "@container changes (max-width: 560px)": "none" } },
  barSum: { display: { default: "inline-flex", "@container changes (max-width: 560px)": "none" } },
  tally: { flex: "none", display: { default: "block", "@container changes (max-width: 560px)": "none" }, fontVariantNumeric: "tabular-nums" },
  commit: {
    display: "flex",
    flexDirection: "column",
    gap: space["--space-6"],
    paddingBlock: space["--space-8"],
    paddingInline: space["--space-12"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-regular"],
    lineHeight: "20px",
    color: color["--text-2"],
  },
  commitHead: { display: "flex", alignItems: "center", gap: space["--space-8"], minWidth: 0 },
  commitTitle: { flex: 1, minWidth: 0, fontWeight: type["--weight-medium"], color: color["--text-1"] },
  commitOne: { fontWeight: type["--weight-regular"], overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  sha: { flex: "none", fontFamily: type["--mono"], fontSize: 11.5, fontWeight: 400, color: color["--text-3"] },
  when: { flex: "none", fontSize: type["--font-size-xs"], color: color["--text-4"] },
  commitBody: { maxWidth: 680, paddingLeft: space["--space-24"], whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
  stale: {
    flex: { default: "none", "@container changes (max-width: 560px)": "1 0 100%" },
    order: { default: 0, "@container changes (max-width: 560px)": 1 },
    display: "flex",
    alignItems: "center",
    gap: space["--space-6"],
    boxSizing: "border-box",
    height: { default: "auto", "@container changes (max-width: 560px)": 34 },
    marginLeft: { default: space["--space-4"], "@container changes (max-width: 560px)": 0 },
    paddingLeft: { default: 0, "@container changes (max-width: 560px)": space["--space-16"] },
    borderTopWidth: { default: 0, "@container changes (max-width: 560px)": "0.5px" },
    borderTopStyle: "solid",
    borderTopColor: color["--border-1"],
    color: color["--text-2"],
  },
  staleSwitch: { marginLeft: { default: 0, "@container changes (max-width: 560px)": "auto" } },
  staleDot: { flex: "none", width: 6, height: 6, borderRadius: "50%", backgroundColor: color["--warning"] },
  outdated: { display: "flex", flexDirection: "column", gap: space["--space-8"], padding: space["--space-12"], borderBottomWidth: "0.5px", borderBottomStyle: "solid", borderBottomColor: color["--border-1"] },
  left: { borderBottomWidth: 0 },
  card: {
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-2"],
    borderRadius: radius["--radius-field"],
    backgroundColor: color["--bg-panel"],
    overflow: "hidden",
    scrollMarginTop: 48,
  },
  head: {
    display: "flex",
    alignItems: "center",
    columnGap: space["--space-8"],
    flexWrap: { default: "nowrap", "@container changes (max-width: 560px)": "wrap" },
    rowGap: 0,
    width: "100%",
    minWidth: 0,
    height: { default: 36, "@container changes (max-width: 560px)": "auto" },
    paddingBlock: 0,
    paddingLeft: 0,
    paddingRight: space["--space-4"],
    backgroundColor: color["--bg-raised"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    textAlign: "left",
    color: color["--text-2"],
  },
  lines: { marginBottom: 0 },
  headOpen: { borderBottomWidth: "0.5px", borderBottomStyle: "solid", borderBottomColor: color["--border-2"] },
  headGlyph: { flex: "none", color: color["--text-3"] },
  fold: {
    flex: 1,
    flexWrap: { default: "nowrap", "@container changes (max-width: 560px)": "wrap" },
    minWidth: 0,
    alignSelf: "stretch",
    columnGap: space["--space-8"],
    rowGap: space["--space-2"],
    paddingBlock: { default: 0, "@container changes (max-width: 560px)": space["--space-8"] },
    paddingLeft: space["--space-12"],
  },
  fileName: { flex: { default: "0 1 auto", "@container changes (max-width: 560px)": "1 0 calc(100% - 24px)" }, width: { default: "auto", "@container changes (max-width: 560px)": 0 }, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", fontWeight: type["--weight-medium"], color: color["--text-1"] },
  foldStill: { display: "flex", alignItems: "center" },
  unchanged: { flex: "none", paddingRight: space["--space-8"], color: color["--text-3"] },
  nameAlone: { flex: "0 1 auto", width: "auto" },
  fileDir: { flex: "1 1 0", minWidth: 0, marginLeft: { default: 0, "@container changes (max-width: 560px)": space["--space-24"] }, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: color["--text-3"] },
  quiet: { margin: 0, paddingBlock: space["--space-10"], paddingInline: space["--space-16"], fontSize: type["--font-size-xs"], color: color["--text-3"] },
  noLive: {
    color: { default: color["--diff-line-no"], [stylex.when.ancestor(":hover", lineMarker)]: color["--text-1"] },
    "::after": {
      content: { default: null, [stylex.when.ancestor(":hover", lineMarker)]: "'+'" },
      position: "absolute",
      top: 1,
      right: -9,
      zIndex: 1,
      width: 18,
      height: 18,
      borderRadius: radius["--radius-mark"],
      backgroundColor: color["--accent"],
        boxShadow: shadow["--shadow-panel"],
      fontFamily: type["--font"],
      fontSize: type["--font-size-md"],
      fontWeight: type["--weight-medium"],
      lineHeight: "18px",
      fontVariantLigatures: "normal",
      textAlign: "center",
      color: color["--on-accent"],
    },
  },
  noPicked: { color: color["--text-1"], borderLeftColor: color["--accent"] },
  hunk: {
    paddingTop: space["--space-4"],
    paddingRight: space["--space-12"],
    paddingBottom: space["--space-4"],
    paddingLeft: 48,
    borderTopWidth: "0.5px",
    borderTopStyle: "solid",
    borderTopColor: color["--border-1"],
    fontFamily: type["--mono"],
    fontSize: 11,
    fontWeight: 400,
    lineHeight: "normal",
    fontVariantLigatures: "normal",
    color: color["--text-4"],
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  gap: {
    verticalAlign: "middle",
    borderTopWidth: "0.5px",
    borderTopStyle: "solid",
    borderTopColor: color["--border-1"],
    borderBottomWidth: "0.5px",
    borderBottomStyle: "solid",
    borderBottomColor: color["--border-1"],
  },
  gapArrows: { paddingBlock: 1, paddingInline: 0 },
  gapLine: { paddingBlock: 0, paddingRight: 60, paddingLeft: space["--space-12"], textAlign: "center", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  gapCount: { fontFamily: type["--font"], fontSize: 11, fontWeight: type["--weight-regular"], lineHeight: "normal", fontVariantLigatures: "normal", color: color["--text-3"] },
  comment: { paddingTop: space["--space-8"], paddingRight: space["--space-12"], paddingBottom: space["--space-10"], paddingLeft: 48 },
});

const cm = stylex.create({
  area: { minHeight: 40, fontSize: type["--font-size-sm"], lineHeight: "20px" },
  sendNow: {
    justifyContent: "normal",
    opacity: { default: null, ":disabled": 0.4 },
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  key: { fontWeight: type["--weight-regular"], opacity: 0.6 },
});
