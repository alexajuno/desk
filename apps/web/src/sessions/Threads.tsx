// The threads on diff lines in Changes, as GitHub's review threads (the server's comments.ts; desk issue
// "Comments stay on their diff lines, as GitHub's threads", whose four mockups, 16 Nov, these follow): a comment waits on
// its lines, Pending, until Submit review sends all of them to the session as one message; the session's answers come
// under them; a resolved thread folds into one line, and opens again with a click.
import * as stylex from "@stylexjs/stylex";
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { cloneElement, useContext, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { postJson, reason } from "../api/http";
import { issues, type DiffComment, type DiffThread } from "../store/issues";
import { GLYPH } from "../ui/icons";
import { toast } from "../ui/toast";
import { live } from "./live";
import { Answerer, answeringOf, type Answering } from "./answering";
import { Words } from "./Words";
import { Button } from "../ui/Button";
import { CountPill } from "../ui/CountPill";
import { IconButton } from "../ui/IconButton";
import { LineButton } from "../ui/LineButton";
import { media } from "../ui/media.stylex";
import { ReplyField } from "../ui/ReplyField";
import { Shimmer } from "../ui/Shimmer";
import { cls, join } from "../ui/sx";
import { color, radius, shadow, space, type } from "../ui/tokens.stylex";
import { WorkRing } from "../ui/WorkRing";

// When it was written, as the Inbox writes it: now, 5m, 13h, 3d, 2w.
export function ago(at: number): string {
  const seconds = Date.now() / 1000 - at;
  for (const [size, unit] of [[604800, "w"], [86400, "d"], [3600, "h"], [60, "m"]] as const)
    if (seconds >= size) return `${Math.floor(seconds / size)}${unit}`;
  return "now";
}

// A message from the server for the session, sent into the chat as the user's: false when it could not go.
export async function toSession(session: string, message: string | null | undefined): Promise<boolean> {
  if (!message) return true;
  // A chat on its own page keeps its state apart from the docked one (live.ts, keyOf).
  const own = Boolean(document.querySelector(`.harness .head-tabs[data-session="${session}"]`));
  return live(session, own).send(message, []);
}

// Ask desk, and say why when it refuses.
export async function ask<T>(url: string, body: unknown, method = "POST"): Promise<T | null> {
  const res = method === "POST" ? await postJson(url, body)
    : await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) {
    toast(await reason(res));
    return null;
  }
  return res.json() as Promise<T>;
}

export type Placed = { id: string; start_line: number; line: number } | { id: string; outdated: true };
type Loose = { t: DiffThread; outdated?: boolean };

export const threadsOf = (change: string): DiffThread[] =>
  [...issues.diffThreads.values()].filter((t) => t.change === change).sort((a, b) => a.created - b.created);

export function seatsOf(change: string, f: { path: string; blob?: string; old?: string; threads?: Placed[] }, shown: Set<string>, whole: boolean): { threads: Map<string, DiffThread[]>; loose: Loose[] } {
  const threads = new Map<string, DiffThread[]>(), loose: Loose[] = [];
  for (const t of threadsOf(change)) {
    const same = (side: "old" | "new") => (side === "old" ? t.old === (f.old ?? null) : t.blob === (f.blob ?? null));
    const at = t.path === f.path && same(t.side) && same(t.start_side) ? t : f.threads?.find((p) => p.id === t.id);
    if (!at) continue;
    const key = "outdated" in at ? null : `${t.side}:${at.line}`;
    if (key && shown.has(key)) threads.set(key, [...(threads.get(key) ?? []), t]);
    else if (whole) loose.push({ t, outdated: !key });
  }
  return { threads, loose };
}

const commentsOf = (thread: string): DiffComment[] =>
  [...issues.diffComments.values()].filter((c) => c.thread === thread).sort((a, b) => a.at - b.at);

export function reviewOf(changes: Set<string>): { pending: DiffComment[]; open: number } {
  const mine = new Set([...issues.diffThreads.values()].filter((t) => changes.has(t.change)).map((t) => t.id));
  const pending = [...issues.diffComments.values()].filter((c) => mine.has(c.thread) && c.sent == null);
  const open = [...issues.diffThreads.values()].filter((t) => changes.has(t.change) && t.resolved == null
    && [...issues.diffComments.values()].some((c) => c.thread === t.id && c.sent != null)).length;
  return { pending, open };
}

// Threads opened by a click while resolved, for this visit.
const unfolded = observable.set<string>();
const watched = new Set<string>();
const FRESH = 3;

const ThreadBody = observer(function ThreadBody({ t, quoted, outdated }: { t: DiffThread; quoted?: boolean; outdated?: boolean }) {
  const comments = commentsOf(t.id), last = comments.filter((c) => c.sent != null).at(-1);
  const session = useContext(Answerer), answer = answeringOf(session, t, last);
  useEffect(() => { if (answer) watched.add(t.id); });
  const landed = !answer && last?.author === "claude" && watched.has(t.id);
  if (t.resolved != null && !(landed && t.resolved_by === "claude") && !unfolded.has(t.id))
    return (
      <LineButton className="thread-resolved" onClick={() => runInAction(() => unfolded.add(t.id))} icon={GLYPH.check} quote={(comments[0]?.body ?? "").replace(/`/g, "")}>
        Resolved by {t.resolved_by === "claude" ? "Claude" : "you"}{t.fixed_in && <>, fixed in <span {...stylex.props(s.sha)}>{t.fixed_in}</span></>}
      </LineButton>
    );
  return (
    <div {...stylex.props(s.card)}>
      {quoted && <Quote t={t} />}
      {comments.map((c, n) => (
        <CommentItem key={c.id} c={c} divided={n > 0} outdated={outdated && !n} after={comments[n - 1]?.id} landed={landed && c === last && Date.now() / 1000 - c.at < FRESH}
          resolved={t.resolved != null && t.resolved_by === "claude" && c === last ? t : undefined} />
      ))}
      {answer && <AnswerItem a={answer} after={last!.id} />}
      {comments.some((c) => c.sent != null) && <ThreadFoot t={t} settle={() => watched.delete(t.id)} />}
    </div>
  );
});

// A thread under its last line: its comments, then, once any went, the reply box and Resolve; resolved, one line.
export const ThreadRow = ({ t }: { t: DiffThread }) => (
  <tr data-thread={t.id}><td colSpan={2} {...stylex.props(s.cell)}><ThreadBody t={t} /></td></tr>
);

export const LooseThread = ({ t, outdated }: Loose) => <div data-thread={t.id} {...stylex.props(s.loose)}><ThreadBody t={t} quoted outdated={outdated} /></div>;

const Quote = ({ t }: { t: DiffThread }) => (
  <div {...stylex.props(s.quote)}>
    {t.quote.split("\n").map((line, n) => (
      <div key={n} {...stylex.props(s.quoteLine)}><span {...stylex.props(s.quoteNo)}>{t.start_line + n}</span><span {...stylex.props(s.quoteText)}>{line.slice(1)}</span></div>
    ))}
  </div>
);

const Face = ({ by, children }: { by: "you" | "claude"; children?: ReactNode }) => (
  <span {...stylex.props(s.av, by === "claude" && s.avClaude)}>{by === "claude" ? "C" : "Y"}{children}</span>
);

function AnswerItem({ a, after }: { a: Answering; after: string }) {
  return (
    <div data-answering={a.mood} {...stylex.props(s.comment, s.divided, s.rises)}>
      <Face by="claude">{a.mood === "busy" && <WorkRing />}</Face>
      <div {...stylex.props(s.body)}>
        <div {...stylex.props(s.who)}>
          Claude
          <span role="status" {...stylex.props(s.doing)}>{a.mood === "busy" ? <Shimmer>{a.words}</Shimmer> : a.words}</span>
        </div>
        {a.body && <Words by="claude" text={a.body} msg={after} streaming xstyle={s.text} />}
      </div>
    </div>
  );
}

const CommentItem = observer(function CommentItem({ c, divided, outdated, after, landed, resolved }: { c: DiffComment; divided: boolean; outdated?: boolean; after?: string; landed?: boolean; resolved?: DiffThread }) {
  const pending = c.sent == null;
  return (
    <div {...stylex.props(s.comment, divided && s.divided)}>
      <Face by={c.author}>{landed && <WorkRing done />}</Face>
      <div {...stylex.props(s.body)}>
        <div {...stylex.props(s.who)}>
          {c.author === "claude" ? "Claude" : "You"}
          <span {...stylex.props(s.when)}>{ago(c.at)}</span>
          {pending && <span {...stylex.props(s.pending)}>Pending</span>}
          {resolved && (
            <span {...stylex.props(s.settled)}>
              {cloneElement(GLYPH.check as ReactElement<{ className?: string }>, { className: join("glyph", cls(s.tick)) })}
              {resolved.fixed_in ? <>Fixed in <span {...stylex.props(s.sha)}>{resolved.fixed_in}</span></> : "Resolved"}
            </span>
          )}
          {outdated && <span title="Its lines have changed since" {...stylex.props(s.pending)}>Outdated</span>}
          {pending && (
            <IconButton size="xs" round type="button" xstyle={s.drop} label="Drop this comment"
              onClick={() => void ask(`/api/page/comments/${c.id}`, {}, "DELETE")} icon={GLYPH.close} />
          )}
        </div>
        <Words by={c.author} text={c.body} msg={c.author === "claude" ? after : undefined} xstyle={s.text} />
      </div>
    </div>
  );
});

// Under a thread that went: a reply of yours goes at once and opens the thread again; Resolve folds it, Reopen opens it.
const ThreadFoot = observer(function ThreadFoot({ t, settle }: { t: DiffThread; settle: () => void }) {
  const [text, setText] = useState("");
  async function reply() {
    if (!text.trim()) return;
    const r = await ask<{ message: string | null; to: string }>(`/api/page/threads/${t.id}/reply`, { body: text });
    if (!r) return;
    setText("");
    await toSession(r.to, r.message);
  }
  const resolved = t.resolved != null;
  return (
    <div {...stylex.props(s.foot)}>
      <ReplyField value={text} onChange={setText} onSend={() => void reply()} />
      <Button type="button" size="lg"
        onClick={() => {
          runInAction(() => unfolded.delete(t.id));
          settle();
          void ask(`/api/page/threads/${t.id}/resolve`, { on: !resolved });
        }}>{resolved ? "Reopen" : "Resolve"}</Button>
    </div>
  );
});

// In the Changes bar: the threads still open, and while comments wait, Review with their count and Submit review,
// which opens a box for your words over them and sends them all as one message.
export const ReviewBar = observer(function ReviewBar({ session, changes }: { session: string; changes: Set<string> }) {
  const { pending, open } = reviewOf(changes);
  const [boxed, setBoxed] = useState(false);
  return (
    <>
      {open > 0 && <span {...stylex.props(s.open)} title="Threads not resolved yet">{open} open</span>}
      {pending.length > 0 && <CountPill count={pending.length} onClick={() => setBoxed(!boxed)}>Submit review</CountPill>}
      {boxed && pending.length > 0 && <ReviewBox session={session} pending={pending} close={() => setBoxed(false)} />}
    </>
  );
});

const ReviewBox = observer(function ReviewBox({ session, pending, close }: { session: string; pending: DiffComment[]; close: () => void }) {
  const [text, setText] = useState("");
  const [going, setGoing] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  async function submit() {
    setGoing(true);
    const r = await ask<{ message: string; sent: number; to: string }>(`/api/page/session/${session}/review`, { body: text });
    setGoing(false);
    if (!r) return;
    close();
    if (await toSession(r.to, r.message)) toast(`Review sent: ${r.sent} comment${r.sent === 1 ? "" : "s"}`);
  }
  return (
    <div {...stylex.props(s.box)} onKeyDown={(e) => {
      if (e.key === "Escape") { e.stopPropagation(); close(); }
      else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit(); }
    }}>
      <div {...stylex.props(s.title)}>Submit review</div>
      <textarea ref={box} rows={3} placeholder="Overall words, optional" value={text} onChange={(e) => setText(e.target.value)} {...stylex.props(s.words)} />
      <div {...stylex.props(s.list)}>
        {pending.map((c) => {
          const t = issues.diffThreads.get(c.thread);
          return <div key={c.id} {...stylex.props(s.line)}><span {...stylex.props(s.where)}>{t ? `${t.path.slice(t.path.lastIndexOf("/") + 1)}:${t.start_line === t.line ? t.line : `${t.start_line}-${t.line}`}` : ""}</span> {c.body.replace(/`/g, "")}</div>;
        })}
      </div>
      <div {...stylex.props(s.boxFoot)}>
        <Button type="button" onClick={close}>Cancel</Button>
        <Button type="button" variant="primary" disabled={going} onClick={() => void submit()}>
          Send to Claude <span {...stylex.props(s.key)}>Ctrl Enter</span>
        </Button>
      </div>
    </div>
  );
});

const rise = stylex.keyframes({ from: { opacity: 0, transform: "translateY(4px)" } });

const s = stylex.create({
  rises: {
    animationName: { default: rise, [media.still]: "none" },
    animationDuration: { default: "0.18s", [media.still]: "0s" },
    animationTimingFunction: "ease",
  },
  doing: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: type["--weight-regular"], color: color["--text-4"] },
  settled: { display: "inline-flex", alignItems: "center", whiteSpace: "nowrap", gap: space["--space-4"], fontWeight: type["--weight-regular"], color: color["--text-3"] },
  tick: { width: 12, height: 12, color: color["--accent"] },
  sha: { fontFamily: type["--mono"], fontSize: 11.5, fontWeight: 400 },
  loose: { fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-regular"], lineHeight: "19px" },
  quote: {
    paddingBlock: space["--space-6"],
    borderBottomWidth: "0.5px",
    borderBottomStyle: "solid",
    borderBottomColor: color["--border-1"],
    fontFamily: type["--mono"],
    fontSize: type["--font-size-xs"],
    fontWeight: 400,
    lineHeight: "19px",
    fontVariantLigatures: "none",
    color: color["--text-3"],
  },
  quoteLine: { display: "flex" },
  quoteNo: { flex: "none", width: 36, paddingRight: space["--space-12"], textAlign: "right", color: color["--text-4"], userSelect: "none" },
  quoteText: { flex: 1, minWidth: 0, paddingRight: space["--space-12"], whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
  cell: {
    paddingTop: space["--space-6"],
    paddingRight: space["--space-12"],
    paddingBottom: space["--space-8"],
    paddingLeft: 48,
    verticalAlign: "top",
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-regular"],
    lineHeight: "19px",
    fontVariantLigatures: "normal",
  },
  card: {
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-2"],
    borderRadius: radius["--radius-panel"],
    backgroundColor: color["--bg-raised"],
    overflow: "hidden",
  },
  comment: { display: "flex", gap: space["--space-10"], paddingBlock: space["--space-10"], paddingInline: space["--space-12"] },
  divided: { borderTopWidth: "0.5px", borderTopStyle: "solid", borderTopColor: color["--border-1"] },
  av: {
    position: "relative",
    flex: "none",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: 20,
    height: 20,
    borderRadius: "50%",
    fontFamily: type["--font"],
    fontSize: 10,
    fontWeight: type["--weight-semibold"],
    lineHeight: "20px",
    textAlign: "center",
    backgroundColor: color["--accent"],
    color: color["--on-accent"],
  },
  avClaude: { backgroundColor: color["--bg-active"], color: color["--text-1"] },
  body: { flex: 1, minWidth: 0 },
  who: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-6"],
    height: 18,
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-1"],
  },
  when: { fontWeight: type["--weight-regular"], color: color["--text-4"] },
  pending: {
    display: "inline-flex",
    alignItems: "center",
    height: 18,
    paddingBlock: 0,
    paddingInline: space["--space-6"],
    borderRadius: radius["--radius-pill"],
    fontFamily: type["--font"],
    fontSize: 11,
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--warning"],
    boxShadow: `0 0 0 0.5px ${color["--border-3"]}`,
  },
  drop: { marginLeft: "auto" },
  text: {
    marginTop: 2,
    fontFamily: type["--font"],
    fontSize: type["--font-size-md"],
    fontWeight: type["--weight-regular"],
    lineHeight: "22px",
    color: color["--text-1"],
  },
  foot: {
    display: "flex",
    alignItems: "flex-end",
    gap: space["--space-8"],
    paddingBlock: space["--space-8"],
    paddingInline: space["--space-12"],
    borderTopWidth: "0.5px",
    borderTopStyle: "solid",
    borderTopColor: color["--border-1"],
  },
  open: { display: { default: "inline", "@container changes (max-width: 560px)": "none" }, whiteSpace: "nowrap" },
  box: {
    position: "absolute",
    top: 40,
    right: 20,
    zIndex: 5,
    width: 360,
    display: "flex",
    flexDirection: "column",
    gap: space["--space-10"],
    padding: space["--space-12"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-pop"],
    borderRadius: radius["--radius-bubble"],
    backgroundColor: color["--bg-pop"],
    boxShadow: shadow["--shadow-pop"],
  },
  title: {
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-1"],
  },
  words: {
    width: "100%",
    boxSizing: "border-box",
    paddingBlock: space["--space-8"],
    paddingInline: space["--space-10"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-3"],
    borderRadius: radius["--radius-card"],
    resize: "none",
    backgroundColor: color["--bg-panel"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-regular"],
    lineHeight: "19px",
    color: color["--text-1"],
    outline: "none",
    "::placeholder": { color: color["--text-4"] },
  },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: space["--space-2"],
    maxHeight: 160,
    overflowY: "auto",
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "18px",
    color: color["--text-3"],
  },
  line: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  where: { fontFamily: type["--mono"], fontSize: 11.5, fontWeight: 400, lineHeight: "normal", color: color["--text-2"] },
  boxFoot: { display: "flex", justifyContent: "flex-end", gap: space["--space-8"] },
  key: { fontWeight: type["--weight-regular"], opacity: 0.6 },
});
