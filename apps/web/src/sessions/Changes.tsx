// An issue's Changes, a view of the right half beside its chat (Half.tsx): a card per build step, holding the step's
// diff from the commit its session sent as it ticked the step (changes.ts). Until 4 Nov it took the chat's place, on a
// tab in the chat's head, so that reading a diff hid the chat explaining it ("wanna bring the changes tab to the right
// sidebar similar to diagrams and browser and all other things", the user, 4 Nov). "we have diff show while coding, allowing user to catches the
// problem early" (the user, 28 Oct). The lines are drawn as Linear Diffs draws them, measured on the demo on
// linear.app's Reviews page on 28 Oct: one number column, a tinted line with a coloured edge for what was added or
// deleted, and the counts in green and red.
import { compareStructural, observable, reaction, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { Fragment, useEffect, useRef, useState } from "react";
import { usePage } from "../api/page";
import type { PlanStep } from "../issues/Steps";
import { dock } from "../store/dock";
import { GLYPH } from "../ui/icons";
import { openMenu, toggled, type MenuItem } from "../ui/menu";
import { toast } from "../ui/toast";
import { ask, ReviewBar, ThreadRow, threadsOn, toSession } from "./Threads";

type Line = [kind: " " | "+" | "-", old: number | null, now: number | null, text: string];
// A file's length is how many lines it has at the step's commit (changes.ts), there when its hidden lines can open.
type FileDiff = { path: string; was?: string; blob?: string; added: number; deleted: number; binary?: true; cut?: true; length?: number; hunks: { header: string; lines: Line[] }[] };
export type StepDiff = { place: string; title: string; state: PlanStep["state"]; note?: string; commit: string; added: number; deleted: number; files: FileDiff[] };

// A file with more changed lines than this starts folded, so one big file doesn't bury the rest.
const OPEN_LINES = 400;
// How many hidden lines an arrow opens, as GitHub's do: the hunk you read stays in view.
const MORE_LINES = 20;
// Whole file draws a file at once only up to this many lines; a longer one opens 20 at a time. desk's longest file,
// pnpm-lock.yaml, has 3,799 (step 1.3, 4 Nov).
const WHOLE_LINES = 5000;

// The whole branch's diff, each file once with the places of the steps that touched it (changes.ts, wholeOf).
type WholeFile = FileDiff & { steps?: string[] };
type WholeDiff = { base: string; commit: string; added: number; deleted: number; files: WholeFile[] };

// What the page reads: each step's diff, the whole branch's, what changed since the commit the page asks with (since),
// the newest commit Changes last showed (seen), and the files ticked Reviewed, each as path and blob joined by a NUL.
type ChangesData = { steps: StepDiff[]; whole: WholeDiff | null; since: WholeDiff | null; seen: string | null; reviewed: string[] };

// The commit Changes last showed as this visit to the chat began, per issue: Since you last looked starts there for the
// whole visit, while the page marks the newest seen; "" when none was. Gone when you leave the chat, as what was read.
const looked = observable.map<string, string>({}, { deep: false });

const useChanges = (slug: string) => {
  const from = looked.get(slug);
  return usePage<ChangesData>(`/api/page/issue/${slug}/changes${from ? `?since=${encodeURIComponent(from)}` : ""}`).data ?? null;
};

// Files ticked or unticked Reviewed on this page, by issue, path and blob, over what desk last said: drawn at once,
// while desk keeps it (reviews.ts).
const ticks = observable.map<string, boolean>({}, { deep: false });
const tickKey = (slug: string, f: FileDiff) => `${slug}\0${f.path}\0${f.blob ?? "gone"}`;
const isReviewed = (slug: string, f: FileDiff, kept: string[]) =>
  ticks.get(tickKey(slug, f)) ?? kept.includes(`${f.path}\0${f.blob ?? "gone"}`);

function tick(slug: string, f: FileDiff, on: boolean) {
  runInAction(() => ticks.set(tickKey(slug, f), on));
  void fetch(`/api/page/issue/${slug}/reviewed`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ path: f.path, blob: f.blob ?? null, on }) })
    .then((r) => { if (!r.ok) throw new Error(`desk answered ${r.status}`); })
    .catch((e: Error) => { runInAction(() => ticks.delete(tickKey(slug, f))); toast(`Could not keep the tick: ${e.message}`); });
}

function see(slug: string, commit: string) {
  void fetch(`/api/page/issue/${slug}/seen`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ commit }) });
}

// Whether any of the steps carries a commit, so has a diff to show.
export const anyCommit = (steps: (PlanStep & { commit?: string })[] | null | undefined): boolean =>
  Boolean(steps?.some((s) => s.commit || anyCommit(s.kids)));

// The commit of the last step in the list that carries one: the newest step's diff.
export const lastCommit = (steps: (PlanStep & { commit?: string })[] | null | undefined): string | null =>
  (steps ?? []).reduce<string | null>((last, s) => lastCommit(s.kids) ?? s.commit ?? last, null);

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
  return { place, commit: at.commit, path: at.path, start_side: s0, start_line: Number(n0), side: s1, line: Number(n1),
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
  if (e.button !== 0 || !row || !(e.target as Element).closest(".diff-no")) return;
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
  const row = document.querySelector<HTMLTableRowElement>(".changes table.diff tr[data-key]:hover");
  if (!row) return Boolean(document.querySelector(".changes:hover") && (toast("Point at a line to comment on it, or click its number"), true));
  const place = row.closest<HTMLElement>("[data-place]")!.dataset.place!, path = row.closest<HTMLElement>("[data-path]")!.dataset.path!;
  const key = row.dataset.key!;
  if (!row.classList.contains("picked")) runInAction(() => picked.set({ place, path, from: key, to: key, drag: false }));
  requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".diff-comment textarea")?.focus({ preventScroll: true }));
  return true;
}

export function Counts({ added, deleted }: { added: number; deleted: number }) {
  return <span className="diff-counts"><span className="diff-added">+{added}</span><span className="diff-deleted">−{deleted}</span></span>;
}

// Which part of the branch the half shows, per issue, as Linear's Commit filter picks commits: "all", the whole branch,
// or a step's place. Unpicked, it is the newest step while steps still run, as the one to read before saying next, and
// the whole branch once every step is done, as the thing to approve.
const chosen = observable.map<string, string>({}, { deep: false });
// The file list beside the cards, which Linear's Files pill shows and hides.
const listed = observable.box(true);

// A thread's lines in Changes, from its card in the chat: the half opens on its step, and the thread scrolls into view,
// opened if it was resolved (Threads.tsx).
export function showThread(slug: string, place: string, thread: string) {
  if (!dock.session) return;
  runInAction(() => { if (place) chosen.set(slug, place); dock.setHalf(dock.session!, "changes", true); });
  let tries = 0;
  const look = () => {
    const row = document.querySelector<HTMLElement>(`.changes [data-thread="${thread}"]`);
    if (row) { row.scrollIntoView({ block: "center" }); row.querySelector<HTMLElement>(".thread-resolved")?.click(); }
    else if (++tries < 20) setTimeout(look, 100);
  };
  requestAnimationFrame(look);
}

function viewOf(slug: string, steps: StepDiff[], since: WholeDiff | null): string {
  const pick = chosen.get(slug);
  if (pick === "all" || (pick === "since" && since) || steps.some((s) => s.place === pick)) return pick!;
  return steps.every((s) => s.state === "done") ? "all" : steps[steps.length - 1].place;
}

// The half on the Changes, as Linear's Diff view (step 1, 11 Nov: "oh, linear's design looks rather beautiful. clone
// their"): a bar of pills, Files, the step filter and its arrows, and how much it changed at its right; then the file
// list beside the files' cards, scrolling under it. "between steps, the same file can be changed... in the end, it's
// still require to read the whole code change" (the user, 11 Nov), so All steps shows each file once.
export const ChangesHalf = observer(function ChangesHalf({ slug }: { slug: string }) {
  const data = useChanges(slug);
  const newest = data?.steps[data.steps.length - 1]?.commit;
  // The first answer of a visit says where Since you last looked starts; from then on, the newest commit shown is seen.
  useEffect(() => {
    if (!data) return;
    if (!looked.has(slug)) runInAction(() => looked.set(slug, data.seen ?? ""));
    if (newest && newest !== data.seen) see(slug, newest);
  }, [slug, data, newest]);
  if (!data) return <div className="changes-half"><p className="convo-empty">Reading the changes…</p></div>;
  const { steps, whole, reviewed } = data, since = looked.get(slug) && data.since?.base === looked.get(slug) ? data.since : null;
  if (!steps.length || !whole) return <div className="changes-half"><p className="convo-empty">No step has sent its commit yet.</p></div>;
  const view = viewOf(slug, steps, since), step = steps.find((s) => s.place === view);
  const branch = view === "since" ? since! : whole;
  const shown = step ? { place: step.place, commit: step.commit, files: step.files as WholeFile[], added: step.added, deleted: step.deleted }
    : { place: "", commit: branch.commit, files: branch.files, added: branch.added, deleted: branch.deleted };
  const done = shown.files.filter((f) => isReviewed(slug, f, reviewed)).length;
  const walk = (by: 1 | -1) => {
    const all = ["all", ...(since ? ["since"] : []), ...steps.map((s) => s.place)], at = all.indexOf(view);
    runInAction(() => chosen.set(slug, all[(at + by + all.length) % all.length]));
  };
  return (
    <div className="changes-half">
      <div className="changes-bar">
        <button type="button" className={`changes-pill${listed.get() ? " on" : ""}`} aria-pressed={listed.get()} title="Files"
          onClick={() => runInAction(() => listed.set(!listed.get()))}>
          {GLYPH.files}Files<span className="changes-pill-n">{shown.files.length}</span>
        </button>
        <StepFilter slug={slug} steps={steps} since={since} view={view} step={step} />
        <button type="button" className="changes-pill round" title="Previous step" onClick={() => walk(-1)}>{GLYPH.up}</button>
        <button type="button" className="changes-pill round" title="Next step" onClick={() => walk(1)}>{GLYPH.down}</button>
        <span className="changes-bar-at">
          <ReviewBar slug={slug} />
          <span className="changes-reviewed" title="Files ticked Reviewed">{done} / {shown.files.length} reviewed</span>
          <Counts added={shown.added} deleted={shown.deleted} />
        </span>
      </div>
      <div className="changes-half-scroll">
        <div className="changes-body">
          {listed.get() && <FileList files={shown.files} done={(f) => isReviewed(slug, f, reviewed)} />}
          <div className="changes" data-place={shown.place}>
            {shown.files.map((f) => (
              <FileCard key={`${shown.commit}:${f.path}`} f={f} place={shown.place} at={{ slug, commit: shown.commit, path: f.path }}
                reviewed={isReviewed(slug, f, reviewed)} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
});

// The step filter, as Linear's Commit filter: the whole branch, or one step's diff, picked from a menu.
// Since you last looked, under All steps, is what the steps after the commit Changes last showed changed, there only
// when a step came since.
const StepFilter = observer(function StepFilter({ slug, steps, since, view, step }: { slug: string; steps: StepDiff[]; since: WholeDiff | null; view: string; step?: StepDiff }) {
  const pick = (to: string) => runInAction(() => chosen.set(slug, to));
  const after = since ? steps.length - steps.findIndex((s) => s.commit === since.base) - 1 : 0;
  const items = (): MenuItem[] => [
    { label: "All steps", hint: `${steps.length} ${steps.length === 1 ? "step" : "steps"}`, current: view === "all", run: () => pick("all"), group: 0 },
    ...(since ? [{ label: "Since you last looked", hint: `${after} ${after === 1 ? "step" : "steps"}`, current: view === "since", run: () => pick("since"), group: 0 }] : []),
    ...steps.map((s) => ({ label: `${s.place}  ${s.title}`, hint: `+${s.added} −${s.deleted}`, current: view === s.place,
      run: () => pick(s.place), group: 1, heading: "Steps" })),
  ];
  return (
    <button type="button" className="changes-pill changes-step-pick" title="Pick a step"
      onClick={(e) => { if (!toggled(e.currentTarget)) openMenu({ anchor: e.currentTarget, items, className: "changes-steps" }); }}>
      {GLYPH.commit}
      {step ? <><span className="change-place">{step.place}</span><span className="changes-pill-title">{step.title}</span></>
        : view === "since" ? <>Since you last looked<span className="changes-pill-n">{after}</span></>
        : <>All steps<span className="changes-pill-n">{steps.length}</span></>}
    </button>
  );
});

// The files beside the cards, as Linear's list under its Files pill: a filter box, then each file's name and folder; a
// click brings its card into view.
const FileList = observer(function FileList({ files, done }: { files: FileDiff[]; done: (f: FileDiff) => boolean }) {
  const [query, setQuery] = useState(""), [at, setAt] = useState<string | null>(null);
  const q = query.trim().toLowerCase();
  const go = (path: string) => {
    setAt(path);
    document.querySelector(`.changes .change-file[data-path="${CSS.escape(path)}"]`)?.scrollIntoView({ block: "start" });
  };
  return (
    <nav className="changes-files" aria-label="Files">
      <label className="changes-filter">{GLYPH.search}<input type="text" placeholder="Filter files…" value={query} spellCheck={false}
        onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setQuery(""); (e.target as HTMLElement).blur(); } }} /></label>
      {files.filter((f) => !q || f.path.toLowerCase().includes(q)).map((f) => {
        const slash = f.path.lastIndexOf("/");
        return (
          <button key={f.path} type="button" className={`changes-file-row${at === f.path ? " on" : ""}${done(f) ? " reviewed" : ""}`} title={f.path} onClick={() => go(f.path)}>
            {done(f) ? GLYPH.check : GLYPH.file}<span className="changes-file-name">{f.path.slice(slash + 1)}</span><span className="changes-file-dir">{f.path.slice(0, slash + 1)}</span>
          </button>
        );
      })}
    </nav>
  );
});

// A file's card, as Linear's: its icon, name and folder, in All steps the steps that touched it, how much it changed,
// then its lines.
// Reviewed, as Linear's, folds the file, and unticking opens it again; a file ticked starts folded.
const FileCard = observer(function FileCard({ f, place, at, reviewed }: { f: WholeFile; place: string; at: FileAt; reviewed: boolean }) {
  const [open, setOpen] = useState(!reviewed && f.added + f.deleted <= OPEN_LINES);
  const runs = f.length && !f.cut ? hiddenRuns(f, f.length) : null; // none to open with no length, or past the cut
  // Whole file, on a file that hides lines and is short enough to draw at once: lit while none is hidden, by it or by
  // the arrows, and pressed then it folds the file back to its changes alone.
  const canWhole = Boolean(runs && f.length! <= WHOLE_LINES && runs.some((r) => r.to >= r.from));
  const whole = canWhole && hiddenLeft(at, runs!) === 0;
  const slash = f.path.lastIndexOf("/");
  const rows = rowsOf(f, at, runs);
  const p = picked.get(), lit = p && p.place === place && p.path === f.path ? litOf(p, rows) : null;
  const threads = threadsOn(at.slug, at.commit, f.path);
  return (
    <div className="change-file" data-path={f.path}>
      <div className="change-file-head">
        <button type="button" className="change-file-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
          {GLYPH.file}
          <span className="change-file-name">{f.path.slice(slash + 1)}</span>
          <span className="change-file-dir">{f.was ? `from ${f.was}` : f.path.slice(0, slash + 1)}</span>
          {!place && f.steps && f.steps.length > 0 && <span className="change-file-steps" title="The steps that changed it">{f.steps.join(" · ")}</span>}
          <Counts added={f.added} deleted={f.deleted} />
        </button>
        <label className="change-reviewed" title={reviewed ? "Reviewed: untick when it needs reading again" : "Tick once you have read it"}>
          <input type="checkbox" checked={reviewed} onChange={(e) => { tick(at.slug, f, e.target.checked); setOpen(!e.target.checked); }} />
          <span className={`change-check${reviewed ? " checked" : ""}`}>{reviewed && GLYPH.check}</span>Reviewed
        </label>
        {canWhole && (
          <button type="button" className={`change-whole${whole ? " on" : ""}`} aria-pressed={whole}
            title={whole ? "Changes only" : "Whole file"} onClick={() => { setOpen(true); if (whole) foldBack(at); else void openWhole(at, runs!); }}>
            {GLYPH.wholeFile}
          </button>
        )}
      </div>
      {open && (f.binary ? <p className="change-quiet">A binary file: no lines to show.</p>
        : !f.hunks.length && !whole ? <p className="change-quiet">{f.was ? "Moved, unchanged." : "No lines changed."}</p>
        : (
          <table className="diff" onMouseDown={(e) => pickDown(e, f.path)} onMouseOver={(e) => pickOver(e, f.path)}>
            <colgroup><col className="diff-no-col" /><col /></colgroup>
            <tbody>
              {rows.map((r, n) => r.t === "gap" ? <Gap key={r.key} at={at} k={r.k} last={r.last} left={r.left} header={r.header} />
                : r.t === "head" ? <tr key={r.key} className="diff-hunk"><td colSpan={2}>{r.header || " "}</td></tr>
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
      {open && f.cut && <p className="change-quiet">The rest of this file is cut: it changed too many lines to draw.</p>}
    </div>
  );
});

// Where a file of a step's diff is read: the issue, the step's commit and the file's path.
type FileAt = { slug: string; commit: string; path: string };
const fileKey = ({ slug, commit, path }: FileAt) => `${slug}\0${commit}\0${path}`;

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
    got = fetch(`/api/page/issue/${at.slug}/changes/file?commit=${encodeURIComponent(at.commit)}&path=${encodeURIComponent(at.path)}`, { cache: "no-store" })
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
    <button type="button" className="diff-gap-open" title={title} onClick={() => void openRun(at, k, more)}>{icon}</button>
  );
  const lineWord = left === 1 ? "line" : "lines";
  return (
    <tr className="diff-gap">
      <td className="diff-gap-arrows">
        {left <= MORE_LINES ? arrow(GLYPH.openAll, `Show the ${left} unchanged ${lineWord}`, k === 0 ? { bottom: left } : { top: left }) : (
          <>
            {k > 0 && arrow(GLYPH.openDown, `Show ${MORE_LINES} more lines down`, { top: MORE_LINES })}
            {!last && arrow(GLYPH.openUp, `Show ${MORE_LINES} more lines up`, { bottom: MORE_LINES })}
          </>
        )}
      </td>
      <td className="diff-gap-line" title={header || undefined}><span className="diff-gap-count">{left} unchanged {lineWord}</span></td>
    </tr>
  );
}

// A line of the file's table, lit while picked, its key and stretch on its row for the pick's mouse (pickDown).
function LineRow({ r: { key, line: [kind, old, now, text], stretch, open }, picked }: { r: LineAt; picked: boolean }) {
  const tint = kind === "+" ? "diff-add" : kind === "-" ? "diff-del" : open ? "diff-open" : "";
  return (
    <tr className={`${tint}${picked ? " picked" : ""}`.trim() || undefined} data-key={key} data-stretch={stretch} data-no={kind === "-" ? old! : now!} data-kind={kind}>
      <td className="diff-no">{kind === "-" ? old : now}</td>
      <td className="diff-code">{text || " "}</td>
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
    const r = await ask<{ message: string | null }>(`/api/page/issue/${at.slug}/comments`, { ...pickOf(place, at, lines), body: text.trim(), send });
    if (!r) return;
    dropPick();
    if (send && (await toSession(r.message))) toast("Sent to the chat");
  }
  return (
    <tr className="diff-comment">
      <td colSpan={2}>
        <div className="composer diff-comment-box">
          <div className="composer-text">
            <textarea ref={box} rows={1} spellCheck={false} placeholder="Leave a comment…" value={text}
              onChange={(e) => runInAction(() => words.set(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void keep(e.ctrlKey || e.metaKey); }
                else if (e.key === "Escape") { e.stopPropagation(); dropPick(); } // before Frame's Esc, which only leaves the box
              }} />
          </div>
          <div className="composer-foot" onMouseDown={(e) => e.preventDefault()}>
            <span className="spacer" />
            <button type="button" className="thread-btn" disabled={!text.trim()} onClick={() => void keep(true)}>
              Send now <span className="thread-key">Ctrl Enter</span>
            </button>
            <button type="button" className="thread-btn primary" disabled={!text.trim()} onClick={() => void keep(false)}>
              Add to review <span className="thread-key">Enter</span>
            </button>
          </div>
        </div>
      </td>
    </tr>
  );
});
