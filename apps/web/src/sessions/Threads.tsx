// The threads on a step's diff lines in Changes, as GitHub's review threads (the server's comments.ts; desk issue
// "Comments stay on their diff lines, as GitHub's threads", whose four mockups, 16 Nov, these follow): a comment waits on
// its lines, Pending, until Submit review sends all of them to the session as one message; the session's answers come
// under them; a resolved thread folds into one line, and opens again with a click.
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState } from "react";
import { postJson, reason } from "../api/http";
import { issues, type DiffComment, type DiffThread } from "../store/issues";
import { GLYPH } from "../ui/icons";
import { toast } from "../ui/toast";
import { live } from "./live";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";

// When it was written, as the Inbox writes it: now, 5m, 13h, 3d, 2w.
function ago(at: number): string {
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

// The threads of a session on one file of one commit, by the line each shows under: old:12 or new:40.
export function threadsOn(session: string, commit: string, path: string): Map<string, DiffThread[]> {
  const by = new Map<string, DiffThread[]>();
  for (const t of issues.diffThreads.values()) {
    if (t.session !== session || t.commit !== commit || t.path !== path) continue;
    const k = `${t.side}:${t.line}`;
    by.set(k, [...(by.get(k) ?? []), t]);
  }
  for (const list of by.values()) list.sort((a, b) => a.created - b.created);
  return by;
}

const commentsOf = (thread: string): DiffComment[] =>
  [...issues.diffComments.values()].filter((c) => c.thread === thread).sort((a, b) => a.at - b.at);

// The comments waiting in the user's review of the session, and its threads still open.
export function reviewOf(session: string): { pending: DiffComment[]; open: number } {
  const mine = new Set([...issues.diffThreads.values()].filter((t) => t.session === session).map((t) => t.id));
  const pending = [...issues.diffComments.values()].filter((c) => mine.has(c.thread) && c.sent == null);
  const open = [...issues.diffThreads.values()].filter((t) => t.session === session && t.resolved == null
    && [...issues.diffComments.values()].some((c) => c.thread === t.id && c.sent != null)).length;
  return { pending, open };
}

// Threads opened by a click while resolved, for this visit.
const unfolded = observable.set<string>();

// A thread under its last line: its comments, then, once any went, the reply box and Resolve; resolved, one line.
export const ThreadRow = observer(function ThreadRow({ t }: { t: DiffThread }) {
  const comments = commentsOf(t.id);
  const sent = comments.some((c) => c.sent != null);
  if (t.resolved != null && !unfolded.has(t.id)) {
    const first = comments[0]?.body ?? "";
    return (
      <tr className="diff-thread" data-thread={t.id}>
        <td colSpan={2}>
          <button type="button" className="thread-resolved" onClick={() => runInAction(() => unfolded.add(t.id))}>
            {GLYPH.check}
            <span>Resolved by {t.resolved_by === "claude" ? "Claude" : "you"}{t.fixed_in ? ` · fixed in step ${t.fixed_in}` : ""}</span>
            <span className="thread-resolved-quote">{first}</span>
          </button>
        </td>
      </tr>
    );
  }
  return (
    <tr className="diff-thread" data-thread={t.id}>
      <td colSpan={2}>
        <div className="thread-card">
          {comments.map((c) => <CommentItem key={c.id} c={c} />)}
          {sent && <ThreadFoot t={t} />}
        </div>
      </td>
    </tr>
  );
});

const CommentItem = observer(function CommentItem({ c }: { c: DiffComment }) {
  const pending = c.sent == null;
  return (
    <div className="thread-comment">
      <span className={`thread-av thread-av-${c.author}`}>{c.author === "claude" ? "C" : "Y"}</span>
      <div className="thread-comment-body">
        <div className="thread-who">
          {c.author === "claude" ? "Claude" : "You"}
          <span className="thread-when">{ago(c.at)}</span>
          {pending && <span className="thread-pending">Pending</span>}
          {pending && (
            <IconButton size="xs" round type="button" className="thread-drop" label="Drop this comment"
              onClick={() => void ask(`/api/page/comments/${c.id}`, {}, "DELETE")} icon={GLYPH.close} />
          )}
        </div>
        <div className="thread-text">{c.body}</div>
      </div>
    </div>
  );
});

// Under a thread that went: a reply of yours goes at once and opens the thread again; Resolve folds it, Reopen opens it.
const ThreadFoot = observer(function ThreadFoot({ t }: { t: DiffThread }) {
  const [text, setText] = useState("");
  async function reply() {
    if (!text.trim()) return;
    const r = await ask<{ message: string | null }>(`/api/page/threads/${t.id}/reply`, { body: text });
    if (!r) return;
    setText("");
    await toSession(t.session, r.message);
  }
  const resolved = t.resolved != null;
  return (
    <div className="thread-foot">
      <input className="thread-reply" placeholder="Reply…" value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void reply(); }
          else if (e.key === "Escape") { e.stopPropagation(); (e.target as HTMLElement).blur(); }
        }} />
      <button type="button"
        onClick={() => {
          runInAction(() => unfolded.delete(t.id));
          void ask(`/api/page/threads/${t.id}/resolve`, { on: !resolved });
        }}>{resolved ? "Reopen" : "Resolve"}</button>
    </div>
  );
});

// In the Changes bar: the threads still open, and while comments wait, Review with their count and Submit review,
// which opens a box for your words over them and sends them all as one message.
export const ReviewBar = observer(function ReviewBar({ session }: { session: string }) {
  const { pending, open } = reviewOf(session);
  const [boxed, setBoxed] = useState(false);
  return (
    <>
      {open > 0 && <span className="changes-open-threads" title="Threads not resolved yet">{open} open</span>}
      {pending.length > 0 && (
        <button type="button" className="review-submit" onClick={() => setBoxed(!boxed)}>
          <span className="review-count">{pending.length}</span>Submit review
        </button>
      )}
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
    const r = await ask<{ message: string; sent: number }>(`/api/page/session/${session}/review`, { body: text });
    setGoing(false);
    if (!r) return;
    close();
    if (await toSession(session, r.message)) toast(`Review sent: ${r.sent} comment${r.sent === 1 ? "" : "s"}`);
  }
  return (
    <div className="review-box" onKeyDown={(e) => {
      if (e.key === "Escape") { e.stopPropagation(); close(); }
      else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit(); }
    }}>
      <div className="review-box-title">Submit review</div>
      <textarea ref={box} rows={3} placeholder="Overall words, optional" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="review-box-list">
        {pending.map((c) => {
          const t = issues.diffThreads.get(c.thread);
          return <div key={c.id}><span>{t ? `${t.path.slice(t.path.lastIndexOf("/") + 1)}:${t.start_line === t.line ? t.line : `${t.start_line}-${t.line}`}` : ""}</span> {c.body}</div>;
        })}
      </div>
      <div className="review-box-foot">
        <button type="button" onClick={close}>Cancel</button>
        <Button type="button" variant="primary" disabled={going} onClick={() => void submit()}>
          Send to Claude <span className="thread-key">Ctrl Enter</span>
        </Button>
      </div>
    </div>
  );
});
