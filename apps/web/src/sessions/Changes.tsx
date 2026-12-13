// A chat's Changes, a tab of it (Half.tsx): a card per file of what its session committed and left uncommitted, in all or
// one commit at a time (changes.ts). From 4 to 17 Nov it sat beside the chat, in a right half ("wanna bring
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
import { CHEVRON, GLYPH } from "../ui/icons";
import { openMenu, toggled, type MenuItem } from "../ui/menu";
import { ShowLinesButton } from "../ui/ShowLinesButton";
import { cls, join, sx } from "../ui/sx";
import { toast } from "../ui/toast";
import { color, motion, radius, shadow, space, type } from "../ui/tokens.stylex";
import { TreeRow } from "../ui/TreeRow";
import { line as lineMarker } from "./diff.stylex";
import { openSession } from "./Dock";
import { ask, ReviewBar, ThreadRow, threadsOn, toSession } from "./Threads";
import { Button } from "../ui/Button";
import { composerArea, ComposerFoot, ComposerFrame, ComposerSpacer, ComposerText } from "../ui/Composer";
import { motion, type } from "../ui/tokens.stylex";
import { IconButton } from "../ui/IconButton";

type Line = [kind: " " | "+" | "-", old: number | null, now: number | null, text: string];
// A file's length is how many lines it has at the step's commit (changes.ts), there when its hidden lines can open.
// A file's at names what its lines are of, a commit or an uncommitted file's blob, which a thread on them holds.
export type FileDiff = { path: string; at: string; was?: string; blob?: string; gone?: true; added: number; deleted: number; binary?: true; cut?: true; length?: number; hunks: { header: string; lines: Line[] }[] };
export type StepDiff = { place: string; title: string; commit: string; added: number; deleted: number; files: FileDiff[] };

// A file with more changed lines than this starts folded, so one big file doesn't bury the rest.
const OPEN_LINES = 400;
// How many hidden lines an arrow opens, as GitHub's do: the hunk you read stays in view.
const MORE_LINES = 20;
// Whole file draws a file at once only up to this many lines; a longer one opens 20 at a time. desk's longest file,
// pnpm-lock.yaml, has 3,799 (step 1.3, 4 Nov).
const WHOLE_LINES = 5000;

// Everything the session changed, each file once (changes.ts, wholeOf).
type WholeDiff = { base: string; commit: string; added: number; deleted: number; files: FileDiff[] };

// What the page reads: each step's diff, the whole, what changed since the commit the page asks with (since),
// the newest commit Changes last showed (seen), and the files ticked Reviewed, each as path and blob joined by a NUL.
type ChangesData = { steps: StepDiff[]; whole: WholeDiff | null; since: WholeDiff | null; seen: string | null; reviewed: string[] };

// The Uncommitted step's commit and place (changes.ts).
const UNCOMMITTED = "uncommitted";

// The commit Changes last showed as this visit to the chat began, per session: Since you last looked starts there for the
// whole visit, while the page marks the newest seen; "" when none was. Gone when you leave the chat, as what was read.
const looked = observable.map<string, string>({}, { deep: false });

// Read again at each tool step the chat takes (taken), as one may have changed a file.
const useChanges = (session: string, taken: number) => {
  const from = looked.get(session);
  return usePage<ChangesData>(`/api/page/session/${session}/changes${from ? `?since=${encodeURIComponent(from)}` : ""}`, taken).data ?? null;
};

// Files ticked or unticked Reviewed on this page, by session, path and blob, over what desk last said: drawn at once,
// while desk keeps it (reviews.ts).
const ticks = observable.map<string, boolean>({}, { deep: false });
const tickKey = (session: string, f: FileDiff) => `${session}\0${f.path}\0${f.blob ?? "gone"}`;
const isReviewed = (session: string, f: FileDiff, kept: string[]) =>
  ticks.get(tickKey(session, f)) ?? kept.includes(`${f.path}\0${f.blob ?? "gone"}`);

function tick(session: string, f: FileDiff, on: boolean) {
  runInAction(() => ticks.set(tickKey(session, f), on));
  void fetch(`/api/page/session/${session}/reviewed`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ path: f.path, blob: f.blob ?? null, on }) })
    .then((r) => { if (!r.ok) throw new Error(`desk answered ${r.status}`); })
    .catch((e: Error) => { runInAction(() => ticks.delete(tickKey(session, f))); toast(`Could not keep the tick: ${e.message}`); });
}

function see(session: string, commit: string) {
  void fetch(`/api/page/session/${session}/seen`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ commit }) });
}

// Lines picked in a step's diff to comment on, as GitHub's + picks them: a click on a line's number picks the line, and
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
// which the message quotes to the session ("Step 2.1, apps/server/src/api.ts:222", then the diff block, prompts.ts).
function pickOf(place: string, at: FileAt, lines: Line[]) {
  const [s0, n0] = sideOf(lines[0]).split(":"), [s1, n1] = sideOf(lines[lines.length - 1]).split(":");
  return { place: place === UNCOMMITTED ? "" : place, commit: at.commit, path: at.path, start_side: s0, start_line: Number(n0), side: s1, line: Number(n1),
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

// Which part of the changes the tab shows, per session, as Linear's Commit filter picks commits: "all", the whole, or a
// step's place. Unpicked, it is the whole, as the thing to approve.
const chosen = observable.map<string, string>({}, { deep: false });
// The file list beside the cards, which Linear's Files pill shows and hides.
const listed = observable.box(true);

// A thread's lines in Changes, from its card in the chat: the tab opens on its step, and the thread scrolls into view,
// opened if it was resolved (Threads.tsx).
export function showThread(session: string, place: string, thread: string) {
  if (!document.querySelector(`.head-tabs[data-session="${session}"]`)) openSession(session); // from the Inbox, which has no tabs
  runInAction(() => { chosen.set(session, place || "all"); dock.setTab(session, "changes"); });
  let tries = 0;
  const look = () => {
    const row = document.querySelector<HTMLElement>(`.changes [data-thread="${thread}"]`);
    if (row) { row.scrollIntoView({ block: "center" }); row.querySelector<HTMLElement>(".thread-resolved")?.click(); }
    else if (++tries < 20) setTimeout(look, 100);
  };
  requestAnimationFrame(look);
}

function viewOf(session: string, steps: StepDiff[], since: WholeDiff | null): string {
  const pick = chosen.get(session);
  if (pick === "all" || (pick === "since" && since) || steps.some((s) => s.place === pick)) return pick!;
  return "all";
}

// The half on the Changes, as Linear's Diff view (step 1, 11 Nov: "oh, linear's design looks rather beautiful. clone
// their"): a bar of pills, Files, the step filter and its arrows, and how much it changed at its right; then the file
// tree beside the files' cards, each scrolling by itself. "between steps, the same file can be changed... in the end, it's
// still require to read the whole code change" (the user, 11 Nov), so All steps shows each file once.
export const ChangesHalf = observer(function ChangesHalf({ session, taken }: { session: string; taken: number }) {
  const data = useChanges(session, taken);
  const newest = data?.steps.filter((s) => s.commit !== UNCOMMITTED).at(-1)?.commit;
  // The first answer of a visit says where Since you last looked starts; from then on, the newest commit shown is seen.
  useEffect(() => {
    if (!data) return;
    if (!looked.has(session)) runInAction(() => looked.set(session, data.seen ?? ""));
    if (newest && newest !== data.seen) see(session, newest);
  }, [session, data, newest]);
  if (!data) return <div {...stylex.props(s.half)}><p {...stylex.props(s.empty)}>Reading the changes…</p></div>;
  const { steps, whole, reviewed } = data, since = looked.get(session) && data.since?.base === looked.get(session) ? data.since : null;
  if (!steps.length || !whole) return <div {...stylex.props(s.half)}><p {...stylex.props(s.empty)}>This chat has changed no code yet.</p></div>;
  const view = viewOf(session, steps, since), step = steps.find((s) => s.place === view);
  const branch = view === "since" ? since! : whole;
  const shown = step ? { place: step.place, commit: step.commit, files: step.files, added: step.added, deleted: step.deleted }
    : { place: "", commit: branch.commit, files: branch.files, added: branch.added, deleted: branch.deleted };
  const tree = treeOf(shown.files), files = filesOf(tree); // the cards in the tree's order, so the two read alike
  const done = shown.files.filter((f) => isReviewed(session, f, reviewed)).length;
  const walk = (by: 1 | -1) => {
    const all = ["all", ...(since ? ["since"] : []), ...steps.map((s) => s.place)], at = all.indexOf(view);
    runInAction(() => chosen.set(session, all[(at + by + all.length) % all.length]));
  };
  return (
    <div {...stylex.props(s.half)}>
      <div {...stylex.props(s.bar)}>
        <BarPill on={listed.get()} aria-pressed={listed.get()} title="Files" icon={GLYPH.files} count={shown.files.length}
          onClick={() => runInAction(() => listed.set(!listed.get()))}>Files</BarPill>
        <StepFilter session={session} steps={steps} since={since} view={view} step={step} />
        <BarPill round title="Previous step" icon={GLYPH.up} onClick={() => walk(-1)} />
        <BarPill round title="Next step" icon={GLYPH.down} onClick={() => walk(1)} />
        <span {...stylex.props(s.barAt)}>
          <ReviewBar session={session} />
          <span title="Files ticked Reviewed" {...stylex.props(s.reviewed)}>{done} / {shown.files.length} reviewed</span>
          <Counts added={shown.added} deleted={shown.deleted} xstyle={s.barCounts} />
        </span>
      </div>
      <div {...stylex.props(s.body)}>
        {listed.get() && <FileTree key={`${shown.commit}:${shown.place}`} tree={tree} done={(f) => isReviewed(session, f, reviewed)} />}
        <div {...sx("changes-half-scroll", s.scroll)}>
          <div data-place={shown.place} {...sx("changes", s.cards)}>
            {files.map((f) => (
              <FileCard key={`${shown.commit}:${f.path}`} f={f} place={shown.place} at={{ session, commit: f.at, path: f.path, since: view === "since" ? since!.base : "" }}
                reviewed={isReviewed(session, f, reviewed)} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
});

// The step filter, as Linear's Commit filter: the whole, or one step's diff, picked from a menu.
// Since you last looked, under All steps, is what the steps after the commit Changes last showed changed, there only
// when a step came since.
const StepFilter = observer(function StepFilter({ session, steps, since, view, step }: { session: string; steps: StepDiff[]; since: WholeDiff | null; view: string; step?: StepDiff }) {
  const pick = (to: string) => runInAction(() => chosen.set(session, to));
  const after = since ? steps.length - steps.findIndex((s) => s.commit === since.base) - 1 : 0;
  const items = (): MenuItem[] => [
    { label: "All steps", hint: `${steps.length} ${steps.length === 1 ? "step" : "steps"}`, current: view === "all", run: () => pick("all"), group: 0 },
    ...(since ? [{ label: "Since you last looked", hint: `${after} ${after === 1 ? "step" : "steps"}`, current: view === "since", run: () => pick("since"), group: 0 }] : []),
    ...steps.map((s) => ({ label: s.title, hint: `+${s.added} −${s.deleted}`, current: view === s.place,
      run: () => pick(s.place), group: 1, heading: "Steps" })),
  ];
  return (
    <BarPill title="Pick a step" icon={GLYPH.commit} xstyle={s.stepPick} count={step ? undefined : view === "since" ? after : steps.length}
      onClick={(e) => { if (!toggled(e.currentTarget)) openMenu({ anchor: e.currentTarget, items, className: "changes-steps" }); }}>
      {step ? <span {...stylex.props(s.stepTitle)}>{step.title}</span> : view === "since" ? "Since you last looked" : "All steps"}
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

const FileTree = observer(function FileTree({ tree, done }: { tree: Folder; done: (f: FileDiff) => boolean }) {
  const [query, setQuery] = useState(""), [at, setAt] = useState<string | null>(null);
  const [folds, setFolds] = useState<Record<string, boolean>>({}); // folded by a click, true, or opened, false
  const nav = useRef<HTMLElement>(null), list = useRef<HTMLDivElement>(null), chose = useRef<string | null>(null);
  const q = query.trim().toLowerCase();
  const shown = q ? treeOf(filesOf(tree).filter((f) => f.path.toLowerCase().includes(q))) : tree;
  // The card being read is the last whose top has passed the top of the cards' view; once they can scroll no further,
  // the one a click brought into view, which may never reach the top.
  useEffect(() => {
    const box = nav.current?.parentElement?.querySelector<HTMLElement>(".changes-half-scroll");
    if (!box) return;
    let frame = 0;
    const follow = () => {
      frame = 0;
      const top = box.getBoundingClientRect().top + 40, end = box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
      let path: string | null = null;
      for (const card of box.querySelectorAll<HTMLElement>(".changes > .change-file")) {
        if (path && card.getBoundingClientRect().top > top) break;
        path = card.dataset.path!;
      }
      if (end && chose.current) path = chose.current;
      else chose.current = null;
      setAt(path);
    };
    const on = () => { frame ||= requestAnimationFrame(follow); };
    follow();
    box.addEventListener("scroll", on, { passive: true });
    return () => { box.removeEventListener("scroll", on); cancelAnimationFrame(frame); };
  }, [tree]);
  // The lit row stays in view of the list, which scrolls by itself.
  useEffect(() => {
    const box = list.current, row = box?.querySelector<HTMLElement>(".changes-tree-on");
    if (!box || !row) return;
    const b = box.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (r.top < b.top) box.scrollTop -= b.top - r.top + 8;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom + 8;
  }, [at]);
  const go = (path: string) => {
    chose.current = path;
    setAt(path);
    nav.current?.parentElement?.querySelector(`.changes .change-file[data-path="${CSS.escape(path)}"]`)?.scrollIntoView({ block: "start" });
  };
  const rows = (d: Folder, nested: boolean): ReactNode => (
    <ul {...stylex.props(s.tree, nested && s.treeNested)}>
      {d.folders.map((sub) => {
        const all = filesOf(sub), read = all.every(done);
        const open = Boolean(q) || !(folds[sub.path] ?? read);
        const lit = !open && all.some((f) => f.path === at);
        return (
          <li key={sub.path}>
            <TreeRow on={lit} nested={nested} hook={lit ? "changes-tree-on" : undefined}
              aria-expanded={open} title={sub.path} onClick={() => setFolds({ ...folds, [sub.path]: open })}>
              <span {...stylex.props(s.treeIcon, s.treeIconFolder)}>{tinted(CHEVRON, s.chev, open && s.chevOpen)}</span>
              <span {...stylex.props(s.treeName, s.treeNameFolder, read && s.treeNameRead)}>{sub.name}</span>
              {!open && (read ? <span title="All reviewed" {...stylex.props(s.treeEnd, s.treeEndRead)}>{GLYPH.check}</span>
                : <span {...stylex.props(s.treeEnd)}>{all.length}</span>)}
            </TreeRow>
            {open && rows(sub, true)}
          </li>
        );
      })}
      {d.files.map((f) => (
        <li key={f.path}>
          <TreeRow on={at === f.path} nested={nested} hook={at === f.path ? "changes-tree-on" : undefined}
            title={f.gone ? `${f.path}, deleted` : f.path} onClick={() => go(f.path)}>
            <span {...stylex.props(s.treeIcon, done(f) && s.treeIconRead)}>{done(f) ? GLYPH.check : GLYPH.file}</span>
            <span {...stylex.props(s.treeName, done(f) && s.treeNameRead, f.gone && s.treeNameGone)}>{baseName(f.path)}</span>
          </TreeRow>
        </li>
      ))}
    </ul>
  );
  return (
    <nav ref={nav} aria-label="Files" {...stylex.props(s.files)}>
      <FilterField icon={GLYPH.search} xstyle={s.filter} placeholder="Filter files…" value={query} spellCheck={false}
        onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setQuery(""); (e.target as HTMLElement).blur(); } }} />
      <div ref={list} {...stylex.props(s.treeScroll)}>{rows(shown, false)}</div>
    </nav>
  );
});

// A file's card, as Linear's: its icon, name and folder, how much it changed, then its lines.
// Reviewed, as Linear's, folds the file, and unticking opens it again; a file ticked starts folded.
const FileCard = observer(function FileCard({ f, place, at, reviewed }: { f: FileDiff; place: string; at: FileAt; reviewed: boolean }) {
  const [open, setOpen] = useState(!reviewed && f.added + f.deleted <= OPEN_LINES);
  const runs = f.length && !f.cut ? hiddenRuns(f, f.length) : null; // none to open with no length, or past the cut
  // Whole file, on a file that hides lines and is short enough to draw at once: lit while none is hidden, by it or by
  // the arrows, and pressed then it folds the file back to its changes alone.
  const canWhole = Boolean(runs && f.length! <= WHOLE_LINES && runs.some((r) => r.to >= r.from));
  const whole = canWhole && hiddenLeft(at, runs!) === 0;
  const slash = f.path.lastIndexOf("/");
  const rows = rowsOf(f, at, runs);
  const p = picked.get(), lit = p && p.place === place && p.path === f.path ? litOf(p, rows) : null;
  const threads = threadsOn(at.session, at.commit, f.path);
  return (
    <div data-path={f.path} {...sx("change-file", s.card)}>
      <div {...stylex.props(s.head, open && s.headOpen)}>
        <BareButton aria-expanded={open} onClick={() => setOpen(!open)} xstyle={s.fold}>
          {tinted(GLYPH.file, s.headGlyph)}
          <span {...stylex.props(s.fileName)}>{f.path.slice(slash + 1)}</span>
          <span {...stylex.props(s.fileDir)}>{f.was ? `from ${f.was}` : f.path.slice(0, slash + 1)}</span>
          <Counts added={f.added} deleted={f.deleted} />
        </BareButton>
        <CheckChip on={reviewed} change={(on) => { tick(at.session, f, on); setOpen(!on); }}
          title={reviewed ? "Reviewed: untick when it needs reading again" : "Tick once you have read it"}>Reviewed</CheckChip>
        {canWhole && (
          <IconButton size="sm" on={whole} type="button" aria-pressed={whole}
            label={whole ? "Changes only" : "Whole file"} onClick={() => { setOpen(true); if (whole) foldBack(at); else void openWhole(at, runs!); }}
            icon={tinted(GLYPH.wholeFile, s.headGlyph)} />
        )}
      </div>
      {open && (f.binary ? <p {...stylex.props(s.quiet)}>A binary file: no lines to show.</p>
        : !f.hunks.length && !whole ? <p {...stylex.props(s.quiet)}>{f.was ? "Moved, unchanged." : "No lines changed."}</p>
        : (
          <table onMouseDown={(e) => pickDown(e, f.path)} onMouseOver={(e) => pickOver(e, f.path)} {...sx("diff", diff.table)}>
            <colgroup><col {...stylex.props(diff.col)} /><col /></colgroup>
            <tbody>
              {rows.map((r, n) => r.t === "gap" ? <Gap key={r.key} at={at} k={r.k} last={r.last} left={r.left} header={r.header} />
                : r.t === "head" ? <tr key={r.key}><td colSpan={2} {...stylex.props(diff.td, s.hunk)}>{r.header || " "}</td></tr>
                : (
                  <Fragment key={r.key}>
                    <LineRow r={r} picked={Boolean(lit && n >= lit[0] && n <= lit[1])} />
                    {(threads.get(sideOf(r.line)) ?? []).map((t) => <ThreadRow key={t.id} t={t} />)}
                    {lit && n === lit[1] && !p!.drag && <CommentBox at={at} place={place} lines={rows.slice(lit[0], lit[1] + 1).flatMap((l) => (l.t === "line" ? [l.line] : []))} />}
                  </Fragment>
                ))}
            </tbody>
          </table>
        ))}
      {open && f.cut && <p {...stylex.props(s.quiet)}>The rest of this file is cut: it changed too many lines to draw.</p>}
    </div>
  );
});

// Where a file of a diff is read: the session, what its lines are of (FileDiff.at), its path, and, in Since you last
// looked, the commit that starts after.
type FileAt = { session: string; commit: string; path: string; since: string };
const fileKey = ({ session, commit, path }: FileAt) => `${session}\0${commit}\0${path}`;

// The runs of lines a file's hunks leave out, in the file's numbers at the step's commit: one above each hunk, then one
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

// A file as the step's commit left it, read the first time one of its hidden lines opens (changes.ts, fileAt), and what
// is open of each of its runs: so many lines from the run's top, under the hunk above, and from its bottom, over the hunk
// below. Both stay while the chat does, through a step folded and opened again, and go when you leave it, so each visit
// starts on the changes alone.
type Opened = { top: number; bottom: number };
const read = observable.map<string, string[]>({}, { deep: false });
const opened = observable.map<string, Opened[]>({}, { deep: false });
const asking = new Map<string, Promise<string[] | null>>();
reaction(() => [dock.session, dock.center], () => runInAction(() => { read.clear(); opened.clear(); looked.clear(); }), { equals: compareStructural });

function readFile(at: FileAt): Promise<string[] | null> {
  const key = fileKey(at), had = read.get(key);
  if (had) return Promise.resolve(had);
  let got = asking.get(key);
  if (!got) {
    got = fetch(`/api/page/session/${at.session}/changes/file?${new URLSearchParams({ commit: at.commit, path: at.path, since: at.since })}`, { cache: "no-store" })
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
const CommentBox = observer(function CommentBox({ at, place, lines }: { at: FileAt; place: string; lines: Line[] }) {
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  const text = words.get();
  async function keep(send: boolean) {
    if (!text.trim()) return;
    const r = await ask<{ message: string | null }>(`/api/page/session/${at.session}/comments`, { ...pickOf(place, at, lines), body: text.trim(), send });
    if (!r) return;
    dropPick();
    if (send && (await toSession(at.session, r.message))) toast("Sent to the chat");
  }
  return (
    <tr className="diff-comment">
      <td colSpan={2} {...stylex.props(diff.td, s.comment)}>
        <ComposerFrame inline>
          <ComposerText>
            <textarea ref={box} rows={1} spellCheck={false} placeholder="Leave a comment…" value={text} {...stylex.props(composerArea.area, cm.area)}
              onChange={(e) => runInAction(() => words.set(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void keep(e.ctrlKey || e.metaKey); }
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
  barCounts: { fontSize: type["--font-size-xs"] },
  body: { flex: 1, minHeight: 0, display: "flex", gap: space["--space-12"], paddingLeft: 20 },
  scroll: { flex: 1, minWidth: 0, overflowY: "auto", paddingTop: space["--space-4"], paddingRight: 20, paddingBottom: 20, paddingLeft: 0 },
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
  treeName: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
  treeNameFolder: { color: color["--text-2"] },
  treeNameRead: { color: color["--text-3"] },
  treeNameGone: { color: color["--text-3"], textDecorationLine: "line-through", textDecorationColor: color["--text-4"] },
  treeEnd: { flex: "none", display: "grid", color: color["--text-4"] },
  treeEndRead: { color: color["--accent"] },
  cards: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: space["--space-12"] },
  card: {
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-2"],
    borderRadius: radius["--radius-field"],
    backgroundColor: color["--bg-panel"],
    overflow: "hidden",
    scrollMarginTop: 4,
  },
  head: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    width: "100%",
    minWidth: 0,
    height: 36,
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
  headOpen: { borderBottomWidth: "0.5px", borderBottomStyle: "solid", borderBottomColor: color["--border-2"] },
  headGlyph: { flex: "none", color: color["--text-3"] },
  fold: { flex: 1, minWidth: 0, alignSelf: "stretch", gap: space["--space-8"], paddingLeft: space["--space-12"] },
  fileName: { flex: "none", fontWeight: type["--weight-medium"], color: color["--text-1"] },
  fileDir: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: color["--text-3"] },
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
