// Comments on a diff's lines as the chat shows them (desk issue "Comments stay on their diff lines, as GitHub's
// threads", steps 2 and 3, 16 Nov): your review, or a comment sent at once, or a reply on a thread, as one card, each
// comment under where it sits; and the session's answers on threads, the same answers its Changes shows under your
// comments, as one card where it made the calls: "for now, i want it to be in both" (the user, 16 Nov). A click on a
// row opens its thread in Changes.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { cloneElement, type ReactElement } from "react";
import { dock } from "../store/dock";
import { issues, type IssueComment } from "../store/issues";
import { CardRow } from "../ui/CardRow";
import { GLYPH } from "../ui/icons";
import { cls, join } from "../ui/sx";
import { color, radius, space, type } from "../ui/tokens.stylex";
import { showThread } from "./Changes";
import { openSession } from "./Dock";
import { answersIn, refused } from "../lib/answer";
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

const ISSUE_HEAD = /^(Comment|Reply) on (DESK-\d+), thread (t-[0-9a-f]{6})$/;
const ISSUE_HOW = "\n\nAnswer it there:";
const ISSUE_CALL = /\/api\/issues\/[^\s"']+\/comments\/t-[0-9a-f]{6}/;

export type Commented = { reply: boolean; issue: string; thread: string; body: string };

export function commentedOf(text: string): Commented | null {
  const cut = text.indexOf(ISSUE_HOW);
  if (cut < 0) return null;
  const [line, ...rest] = text.slice(0, cut).split("\n"), m = ISSUE_HEAD.exec(line);
  if (!m) return null;
  let at = 0;
  while (rest[at]?.startsWith("> ")) at++;
  if (at && rest[at] === "") at++;
  return { reply: m[1] === "Reply", issue: m[2], thread: m[3], body: rest.slice(at).join("\n").trim() };
}

export function showIssueThread(session: string, thread: string) {
  if (!document.querySelector(`.head-tabs[data-session="${session}"]`)) openSession(session);
  dock.setTab(session, "issue");
  let tries = 0;
  const look = () => {
    const row = [...document.querySelectorAll<HTMLElement>(`.issue [data-thread="${thread}"]`)].find((e) => e.checkVisibility());
    if (row) { row.scrollIntoView({ block: "center" }); row.querySelector<HTMLElement>(".thread-resolved")?.click(); }
    else if (++tries < 40) setTimeout(look, 100);
  };
  requestAnimationFrame(look);
}

export function YourComment({ said, session }: { said: Commented; session: string }) {
  return (
    <div {...stylex.props(s.card)}>
      <div {...stylex.props(s.head)}>{said.reply ? "Reply on" : "Comment on"} {said.issue}</div>
      <CardRow onClick={() => showIssueThread(session, said.thread)}>
        <Words by="you" text={said.body} xstyle={s.words} />
      </CardRow>
    </div>
  );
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
export const answeredBy = (tool: Item, result: Item | undefined, session: string): string[] =>
  result && !refused(result) && tool.command && (tool.command.includes(`/api/sessions/${session}/comments`) || ISSUE_CALL.test(tool.command)) ? [...answersIn(tool.command).keys()] : [];

// Claude's side: its answers, each under where it sits, as its Changes shows them; resolved ones say so.
export const ClaudeAnswers = observer(function ClaudeAnswers({ threads, at, session }: { threads: string[]; at: number | undefined; session: string }) {
  return (
    <div {...stylex.props(s.card, s.claude)}>
      <div {...stylex.props(s.head)}>{threads.every((id) => issues.issueThreads.has(id)) ? "Answered on the issue" : "Answered on the lines"}<span {...stylex.props(s.n)}>{threads.length} thread{threads.length === 1 ? "" : "s"}</span></div>
      {threads.filter((id) => issues.diffThreads.has(id) || issues.issueThreads.has(id)).map((id, n) => {
        const asked = issues.issueThreads.get(id);
        if (asked) return <IssueAnswer key={id} t={asked} at={at} divided={n > 0} session={session} />;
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

const IssueAnswer = observer(function IssueAnswer({ t, at, divided, session }: { t: { id: string; issue: number; resolved: number | null }; at: number | undefined; divided: boolean; session: string }) {
  const mine: IssueComment[] = [...issues.issueComments.values()].filter((c) => c.thread === t.id && c.author === "claude").sort((a, b) => a.at - b.at);
  const answer = (at ? mine.filter((c) => c.at * 1000 <= at + 60_000).at(-1) : null) ?? mine.at(-1);
  return (
    <CardRow divided={divided} onClick={() => showIssueThread(session, t.id)}>
      <span {...stylex.props(s.at)}>{issues.idOf(issues.slugOfNum(t.issue) ?? "") ?? ""}</span>
      {answer && <Words by="claude" text={answer.body} xstyle={s.words} />}
      {t.resolved != null && <span {...stylex.props(s.resolved)}>{cloneElement(GLYPH.check as ReactElement<{ className?: string }>, { className: join("glyph", cls(s.tick)) })}Resolved</span>}
    </CardRow>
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
