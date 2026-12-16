// Comments on a diff's lines as the chat shows them (desk issue "Comments stay on their diff lines, as GitHub's
// threads", steps 2 and 3, 16 Nov): your review, or a comment sent at once, or a reply on a thread, as one card, each
// comment under where it sits; and the session's answers on threads, the same answers its Changes shows under your
// comments, as one card where it made the calls: "for now, i want it to be in both" (the user, 16 Nov). A click on a
// row opens its thread in Changes.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { cloneElement, type ReactElement } from "react";
import { issues } from "../store/issues";
import { CardRow } from "../ui/CardRow";
import { GLYPH } from "../ui/icons";
import { cls, join } from "../ui/sx";
import { color, radius, space, type } from "../ui/tokens.stylex";
import { showThread } from "./Changes";
import type { Item } from "./live";
import { Words } from "./Words";

// The line on how to answer closes it.
const HEAD = /^Review of (step [\d.]+|the changes), \d+ comments?$/;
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
export function YourComments({ said, session }: { said: Said; session: string }) {
  const head = said.head ?? (said.items[0].reply ? "Reply on a thread" : "Comment on a diff");
  return (
    <div {...stylex.props(s.card)}>
      <div {...stylex.props(s.head)}>{head.replace(/, \d+ comments?$/, "")}{said.head && <span {...stylex.props(s.n)}>{said.items.length} comment{said.items.length === 1 ? "" : "s"}</span>}</div>
      {said.overall && <CardRow><Words by="you" text={said.overall} xstyle={s.words} /></CardRow>}
      {said.items.map((it, n) => (
        <CardRow key={it.thread + it.body} divided={n > 0 || Boolean(said.overall)} onClick={() => showThread(session, it.thread)}>
          <span {...stylex.props(s.at)}>{shortWhere(it.where)}</span>
          <Words by="you" text={it.body} xstyle={s.words} />
        </CardRow>
      ))}
    </div>
  );
}

// The session's answer calls (POST /api/sessions/<id>/comments/<thread>, api.ts), once desk took them.
const ANSWER = /\/api\/sessions\/([^/\\"'\s]+)\/comments\/(t-[0-9a-f]{6})/;
export function answeredBy(tool: Item, result: Item | undefined, session: string): string | null {
  if (!result || result.error || result.text?.includes('"detail"')) return null;
  const m = ANSWER.exec(tool.input ?? "");
  return m && m[1] === session ? m[2] : null;
}

// Claude's side: its answers, each under where it sits, as its Changes shows them; resolved ones say so.
export const ClaudeAnswers = observer(function ClaudeAnswers({ threads, at, session }: { threads: string[]; at: number | undefined; session: string }) {
  return (
    <div {...stylex.props(s.card, s.claude)}>
      <div {...stylex.props(s.head)}>Answered on the lines<span {...stylex.props(s.n)}>{threads.length} thread{threads.length === 1 ? "" : "s"}</span></div>
      {threads.filter((id) => issues.diffThreads.has(id)).map((id, n) => {
        const t = issues.diffThreads.get(id);
        if (!t) return null;
        // its answer: the newest of Claude's on the thread written by the time of the call, or its newest
        const mine = [...issues.diffComments.values()].filter((c) => c.thread === id && c.author === "claude").sort((a, b) => a.at - b.at);
        const answer = (at ? mine.filter((c) => c.at * 1000 <= at + 60_000).at(-1) : null) ?? mine.at(-1);
        return (
          <CardRow key={id} divided={n > 0} onClick={() => showThread(session, id)}>
            <span {...stylex.props(s.at)}>{t.path.slice(t.path.lastIndexOf("/") + 1)}:{t.start_line === t.line ? t.line : `${t.start_line}-${t.line}`}</span>
            {answer && <Words by="claude" text={answer.body} xstyle={s.words} />}
            {t.resolved != null && <span {...stylex.props(s.resolved)}>{cloneElement(GLYPH.check as ReactElement<{ className?: string }>, { className: join("glyph", cls(s.tick)) })}Resolved{t.fixed_in ? `, fixed in ${t.fixed_in}` : ""}</span>}
          </CardRow>
        );
      })}
    </div>
  );
});

const s = stylex.create({
  card: {
    width: "85%",
    boxSizing: "border-box",
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-2"],
    borderRadius: radius["--radius-bubble"],
    backgroundColor: color["--bg-raised"],
    overflow: "hidden",
  },
  claude: { width: "100%", borderRadius: radius["--radius-card"], backgroundColor: "transparent", backgroundPosition: "0 0" },
  head: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    height: 36,
    paddingBlock: 0,
    paddingInline: space["--space-12"],
    borderBottomWidth: "0.5px",
    borderBottomStyle: "solid",
    borderBottomColor: color["--border-2"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-1"],
  },
  n: { marginLeft: "auto", fontWeight: type["--weight-regular"], fontSize: type["--font-size-xs"], color: color["--text-3"] },
  at: { display: "block", marginBottom: 1, fontFamily: type["--mono"], fontSize: 11.5, fontWeight: 400, lineHeight: "normal", color: color["--accent-text"] },
  resolved: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-4"],
    marginTop: 3,
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    color: color["--text-3"],
  },
  tick: { width: 12, height: 12, color: color["--accent"] },
  words: { fontSize: type["--font-size-sm"], lineHeight: "20px", color: color["--text-1"] },
});
