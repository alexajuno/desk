// Comments on a diff's lines as the chat shows them (desk issue "Comments stay on their diff lines, as GitHub's
// threads", steps 2 and 3, 16 Nov): your review, or a comment sent at once, or a reply on a thread, as one card, each
// comment under where it sits; and the session's answers on threads, the same answers its Changes shows under your
// comments, as one card where it made the calls: "for now, i want it to be in both" (the user, 16 Nov). A click on a
// row opens its thread in Changes.
import { observer } from "mobx-react-lite";
import { issues } from "../store/issues";
import { GLYPH } from "../ui/icons";
import { showThread } from "./Changes";
import type { Item } from "./live";

// The message the server writes (comments.ts): "Review of step 2.1, 2 comments", your words, then each thread as
// "Thread t-1a2b3c, Step 2.1, apps/x.ts:3-4", a diff block and the words; or one thread, or "Reply on thread ...".
// The line on how to answer closes it.
const HEAD = /^Review of (step [\d.]+|the branch), \d+ comments?$/;
const THREAD = /^(?:Reply on t|T)hread (t-[0-9a-f]{6}), (?:Step ([\d.]+), )?(.+)$/;
const HOW = "\n\nAnswer each thread on its lines:";

export type Said = { head: string | null; overall: string; items: { thread: string; place: string; where: string; body: string; reply: boolean }[] };

export function saidOf(text: string): Said | null {
  const cut = text.indexOf(HOW);
  if (cut < 0) return null;
  const blocks = text.slice(0, cut).split(/\n\n(?=(?:Reply on t|T)hread t-[0-9a-f]{6}, )/);
  let head: string | null = null, overall = "";
  if (HEAD.test(blocks[0].split("\n")[0])) {
    const [first, ...rest] = blocks.shift()!.split("\n\n");
    head = first;
    overall = rest.join("\n\n");
  }
  const items: Said["items"] = [];
  for (const b of blocks) {
    const [line, ...after] = b.split("\n"), m = THREAD.exec(line);
    if (!m) return null;
    const words = after.join("\n").replace(/^```diff\n[\s\S]*?\n```\n?/, "");
    items.push({ thread: m[1], place: m[2] ?? "", where: m[3], body: words.trim(), reply: line.startsWith("Reply") });
  }
  return items.length ? { head, overall, items } : null;
}

const shortWhere = (where: string) => where.slice(where.lastIndexOf("/") + 1);

// Your side: the review card, in your message's place on the right.
export function YourComments({ said, slug }: { said: Said; slug: string | null }) {
  const head = said.head ?? (said.items[0].reply ? "Reply on a thread" : "Comment on a diff");
  return (
    <div className="review-card review-card-yours">
      <div className="review-card-head">{head.replace(/, \d+ comments?$/, "")}{said.head && <span className="review-card-n">{said.items.length} comment{said.items.length === 1 ? "" : "s"}</span>}</div>
      {said.overall && <div className="review-card-row">{said.overall}</div>}
      {said.items.map((it) => (
        <button key={it.thread + it.body} type="button" className="review-card-row" disabled={!slug} onClick={() => slug && showThread(slug, it.place, it.thread)}>
          <span className="review-card-at">{shortWhere(it.where)}</span>
          {it.body}
        </button>
      ))}
    </div>
  );
}

// The session's answer calls (POST /api/issues/<slug>/comments/<thread>, api.ts), once desk took them.
const ANSWER = /\/api\/issues\/([^/\\"'\s]+)\/comments\/(t-[0-9a-f]{6})/;
export function answeredBy(tool: Item, result: Item | undefined, slug: string | null): string | null {
  if (!slug || !result || result.error || result.text?.includes('"detail"')) return null;
  const m = ANSWER.exec(tool.input ?? "");
  return m && m[1] === slug ? m[2] : null;
}

// Claude's side: its answers, each under where it sits, as its Changes shows them; resolved ones say so.
export const ClaudeAnswers = observer(function ClaudeAnswers({ threads, at, slug }: { threads: string[]; at: number | undefined; slug: string }) {
  return (
    <div className="review-card review-card-claude">
      <div className="review-card-head">Answered on the lines<span className="review-card-n">{threads.length} thread{threads.length === 1 ? "" : "s"}</span></div>
      {threads.map((id) => {
        const t = issues.diffThreads.get(id);
        if (!t) return null;
        // its answer: the newest of Claude's on the thread written by the time of the call, or its newest
        const mine = [...issues.diffComments.values()].filter((c) => c.thread === id && c.author === "claude").sort((a, b) => a.at - b.at);
        const answer = (at ? mine.filter((c) => c.at * 1000 <= at + 60_000).at(-1) : null) ?? mine.at(-1);
        return (
          <button key={id} type="button" className="review-card-row" onClick={() => showThread(slug, t.place, id)}>
            <span className="review-card-at">{t.path.slice(t.path.lastIndexOf("/") + 1)}:{t.start_line === t.line ? t.line : `${t.start_line}-${t.line}`}</span>
            {answer?.body ?? ""}
            {t.resolved != null && <span className="review-card-resolved">{GLYPH.check}Resolved{t.fixed_in ? `, fixed in step ${t.fixed_in}` : ""}</span>}
          </button>
        );
      })}
    </div>
  );
});
