import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { observable, runInAction } from "mobx";
import { Fragment, useContext, useEffect, useState, type ReactNode } from "react";
import { PRIORITY_NAMES, shortDate, STATE_NAMES, type Priority, type State } from "../lib/desk";
import { issues, type IssueComment, type IssueEvent, type IssueThread } from "../store/issues";
import { Answerer } from "../sessions/answering";
import { useLive } from "../sessions/live";
import { inMessage } from "../sessions/inMessage";
import { sent, whole } from "../sessions/time";
import { ask, AnswerItem, toSession } from "../sessions/Threads";
import { answeringOf } from "../sessions/answering";
import { showIssueThread } from "../sessions/ReviewCards";
import { Words } from "../sessions/Words";
import { confirm } from "../ui/confirm";
import { toast } from "../ui/toast";
import { LabelDot } from "../ui/Chip";
import { GLYPH, PrioIcon, StateIcon } from "../ui/icons";
import { LineButton } from "../ui/LineButton";
import { Mention } from "../ui/Mention";
import { openMenu } from "../ui/menu";
import { QuietButton } from "../ui/QuietButton";
import { ReplyField } from "../ui/ReplyField";
import { sx } from "../ui/sx";
import { Comment, CommentEdit, CommentSettled, CommentTools, CommentWhen, CommentWho, commentText, Face, MoreButton, ResolveButton, ThreadCard, ThreadFoot } from "../ui/Thread";
import { color, space, type } from "../ui/tokens.stylex";
import { hue } from "./labels";

const MENTION = /(@claude\b)/i;
const LONG = 600;
const FRESH = 3;
const STARTING = 60;
const unfolded = observable.set<string>();
const watched = new Set<string>();

type Entry = { kind: "event"; at: number; event: IssueEvent } | { kind: "thread"; at: number; thread: IssueThread };

type Sent = { thread: IssueThread; message: string | null; to: string | null; failed?: string };

async function handOn(r: Sent) {
  if (r.failed) toast(`Saved, but Claude was not reached: ${r.failed}`);
  else if (r.to && r.message) await toSession(r.to, r.message);
  else if (r.to) showIssueThread(r.to, r.thread.id);
}

const commentsOf = (thread: string): IssueComment[] =>
  [...issues.issueComments.values()].filter((c) => c.thread === thread).sort((a, b) => a.at - b.at);

const fresh = (at: number) => Date.now() / 1000 - at < FRESH;

function Said({ c }: { c: IssueComment }) {
  const [all, setAll] = useState(false);
  if (c.author === "claude") return <Words by="claude" text={c.body} xstyle={commentText.text} />;
  const long = c.body.length > LONG && !all;
  const body = c.body.split(MENTION).map((part, n) => (MENTION.test(part) ? <Mention key={n}>{part}</Mention> : <Fragment key={n}>{inMessage(part)}</Fragment>));
  return (
    <>
      <div {...sx("reply body", commentText.text, s.plain, long && s.folded)}>{body}</div>
      {long && <QuietButton kind="more" onClick={() => setAll(true)}>Show all</QuietButton>}
    </>
  );
}

const WHO = { you: "You", claude: "Claude", desk: "desk" } as const;

function Event({ e }: { e: IssueEvent }) {
  const at = e.at * 1000;
  const who = e.who ? WHO[e.who] : null;
  const lead = (verb: string): ReactNode[] => (who ? [<b key="who" {...stylex.props(s.who)}>{who}</b>, verb] : [verb[0].toUpperCase() + verb.slice(1)]);
  const state = (v: string | null) => (v ? [<StateIcon key={`s${v}`} state={v as State} />, STATE_NAMES[v as State] ?? v] : []);
  const priority = (v: string | null) => (v ? [<PrioIcon key={`p${v}`} level={v as Priority} />, PRIORITY_NAMES[v as Priority] ?? v] : []);
  let mark: ReactNode = <span {...stylex.props(s.icon)}>{GLYPH.circle}</span>;
  let words: ReactNode[] = [];
  switch (e.kind) {
    case "created": mark = <span {...stylex.props(s.icon)}>{GLYPH.plus}</span>; words = who ? [<b key="who" {...stylex.props(s.who)}>{who}</b>, "created the issue"] : ["Issue created"]; break;
    case "state": words = [...lead(e.was ? "moved it from" : "moved it to"), ...state(e.was), ...(e.was ? ["to"] : []), ...state(e.now)]; break;
    case "priority": words = [...lead("changed the priority to"), ...priority(e.now)]; break;
    case "title": words = [...lead("renamed it to"), `“${e.now ?? ""}”`]; break;
    case "due": mark = <span {...stylex.props(s.icon)}>{GLYPH.calendar}</span>; words = e.now ? [...lead("set the due date to"), [shortDate(e.now), e.now.split("T")[1]].filter(Boolean).join(", ")] : lead("removed the due date"); break;
    case "parent":
      mark = <span {...stylex.props(s.icon)}>{GLYPH.parent}</span>;
      words = e.was && e.now ? lead(`moved it from ${e.was} to ${e.now}`) : e.now ? lead(`made it a sub-issue of ${e.now}`) : lead(`took it out of ${e.was}`);
      break;
    case "label":
      mark = <span {...stylex.props(s.icon)}>{GLYPH.label}</span>;
      words = e.now ? [...lead("added the label"), <LabelDot key="dot" hue={hue(e.now)} />, e.now] : [...lead("removed the label"), <LabelDot key="dot" hue={hue(e.was ?? "")} />, e.was ?? ""];
      break;
    case "file":
      mark = <span {...stylex.props(s.icon)}>{GLYPH.file}</span>;
      words = who ? [...lead("added"), e.now ?? ""] : [`${e.now ?? ""} added`];
      break;
  }
  if (e.who === "you" || e.who === "claude") mark = <Face by={e.who} />;
  else if (e.who === "desk") mark = <span {...stylex.props(s.icon)}>{GLYPH.system}</span>;
  return (
    <div {...stylex.props(s.event)}>
      <span {...stylex.props(s.mark)}>{mark}</span>
      <span {...stylex.props(s.eventWords)}>{words.map((w, n) => (typeof w === "string" ? <span key={n} {...stylex.props(n === words.length - 1 ? s.text : s.fixed)}>{w}</span> : <Fragment key={n}>{w}</Fragment>))}</span>
      <span {...stylex.props(s.eventWhen)} title={whole(at)}>{sent(at)}</span>
    </div>
  );
}

const Row = observer(function Row({ t, c, n, thread, edit, setEdit, fold }: {
  t: IssueThread; c: IssueComment; n: number; thread: IssueComment[]; edit: string | null; setEdit: (id: string | null) => void; fold: () => void;
}) {
  const [draft, setDraft] = useState(c.body);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const mine = c.author === "you";
  const save = async () => {
    if (!draft.trim()) return;
    setBusy(true);
    const r = await ask<unknown>(`/api/page/issue-comments/${c.id}`, { body: draft.trim() }, "PATCH");
    setBusy(false);
    if (r) setEdit(null);
  };
  const drop = () => void ask<unknown>(`/api/page/issue-comments/${c.id}`, {}, "DELETE");
  const more = (e: { currentTarget: Element }) => {
    const anchor = e.currentTarget;
    setMenu(true);
    openMenu({
      anchor, end: true, onClose: () => setMenu(false), items: () => [
        { label: "Edit", icon: GLYPH.pencil, run: () => { setDraft(c.body); setEdit(c.id); } },
        { label: "Delete", icon: GLYPH.trash, run: () => (n === 0 && thread.length > 1
          ? confirm({ anchor, text: `Delete this comment and its ${thread.length - 1} ${thread.length === 2 ? "reply" : "replies"}?`, label: "Delete", run: drop })
          : drop()) },
      ],
    });
  };
  return (
    <Comment by={c.author} divided={n > 0} rises={fresh(c.at)} data-comment={c.id}>
      <CommentWho>
        {c.author === "claude" ? "Claude" : "You"}
        <CommentWhen><span title={whole(c.at * 1000)}>{sent(c.at * 1000)}</span>{c.edited != null && <span title={whole(c.edited * 1000)}> Edited</span>}</CommentWhen>
        {t.resolved != null && t.resolved_by === "claude" && c === thread.at(-1) && <CommentSettled>Resolved</CommentSettled>}
        {n === 0 && (
          <CommentTools kept={menu}>
            {mine && edit !== c.id && <MoreButton onClick={more} />}
            <ResolveButton resolved={t.resolved != null} onClick={() => { fold(); void ask<unknown>(`/api/page/issue-threads/${t.id}/resolve`, { on: t.resolved == null }); }} />
          </CommentTools>
        )}
        {n > 0 && mine && edit !== c.id && <CommentTools kept={menu}><MoreButton onClick={more} /></CommentTools>}
      </CommentWho>
      {edit === c.id
        ? <CommentEdit value={draft} onChange={setDraft} onSave={() => void save()} onCancel={() => setEdit(null)} busy={busy} />
        : <Said c={c} />}
    </Comment>
  );
});

const Thread = observer(function Thread({ slug, t }: { slug: string; t: IssueThread }) {
  const open = unfolded.has(t.id);
  const unfold = () => runInAction(() => unfolded.add(t.id));
  const fold = () => runInAction(() => { watched.delete(t.id); unfolded.delete(t.id); });
  const [text, setText] = useState("");
  const [edit, setEdit] = useState<string | null>(null);
  const context = useContext(Answerer);
  const own = useLive(context ? null : issues.sessionOf(slug), false);
  const comments = commentsOf(t.id);
  const first = comments[0], last = comments.at(-1);
  const starting = t.asked != null && t.resolved == null && last?.author === "you" && !issues.sessionOf(slug) && Date.now() / 1000 - last.at < STARTING;
  const answer = answeringOf(context ?? own, t, last) ?? (starting ? { mood: "busy" as const, words: "Starting", body: "" } : null);
  useEffect(() => { if (answer) watched.add(t.id); });
  const landed = !answer && last?.author === "claude" && watched.has(t.id);
  if (!first) return null;
  if (t.resolved != null && !open && !(landed && t.resolved_by === "claude"))
    return (
      <span data-thread={t.id}>
        <LineButton className="thread-resolved" onClick={unfold} icon={GLYPH.check} quote={first.body.replace(/`/g, "")}>Resolved by {t.resolved_by === "claude" ? "Claude" : "you"}</LineButton>
      </span>
    );
  const reply = async () => {
    if (!text.trim()) return;
    const words = text.trim();
    setText("");
    const r = await ask<Sent>(`/api/page/issue-threads/${t.id}/reply`, { body: words });
    if (!r) return setText((now) => now || words);
    await handOn(r);
  };
  return (
    <ThreadCard white rises={fresh(first.at)} data-thread={t.id}>
      {comments.map((c, n) => <Row key={c.id} t={t} c={c} n={n} thread={comments} edit={edit} setEdit={setEdit} fold={fold} />)}
      {answer && <AnswerItem a={answer} after={last!.id} />}
      <ThreadFoot value={text} onChange={setText} onSend={() => void reply()} placeholder="Reply…" />
    </ThreadCard>
  );
});

export const Activity = observer(function Activity({ slug, events }: { slug: string; events: IssueEvent[] }) {
  const num = issues.bySlug.get(slug)?.num ?? null;
  const [text, setText] = useState("");
  const send = async () => {
    if (!text.trim()) return;
    const words = text.trim();
    setText("");
    const r = await ask<Sent>(`/api/page/issues/${encodeURIComponent(slug)}/comments`, { body: words });
    if (!r) return setText((now) => now || words);
    await handOn(r);
  };
  const entries: Entry[] = [
    ...events.map((event): Entry => ({ kind: "event", at: event.at, event })),
    ...[...issues.issueThreads.values()].filter((t) => t.issue === num).map((thread): Entry => ({ kind: "thread", at: commentsOf(thread.id)[0]?.at ?? thread.created, thread })),
  ].sort((a, b) => a.at - b.at);
  return (
    <section {...sx("activity", s.activity)}>
      <h2 {...stylex.props(s.head)}>Activity</h2>
      <div {...stylex.props(s.list)}>
        {entries.map((x) => x.kind === "event"
          ? <Event key={x.event.id} e={x.event} />
          : <Thread key={x.thread.id} slug={slug} t={x.thread} />)}
        <ReplyField value={text} onChange={setText} onSend={() => void send()} placeholder="Leave a comment…" />
      </div>
    </section>
  );
});

const s = stylex.create({
  activity: { marginTop: 0, marginBottom: space["--space-24"] },
  head: {
    margin: 0,
    marginBottom: space["--space-12"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-lg"],
    fontWeight: type["--weight-semibold"],
    color: color["--text-1"],
  },
  list: { display: "flex", flexDirection: "column", gap: space["--space-8"], marginInline: -8 },
  plain: { whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
  folded: {
    display: "block",
    maxHeight: 110,
    overflow: "hidden",
    WebkitMaskImage: `linear-gradient(to bottom, ${color["--text-1"]} 60%, transparent)`,
    maskImage: `linear-gradient(to bottom, ${color["--text-1"]} 60%, transparent)`,
  },
  event: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-10"],
    minHeight: 24,
    paddingInline: space["--space-12"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    color: color["--text-3"],
  },
  mark: { flex: "none", display: "flex", alignItems: "center", justifyContent: "center", width: 20 },
  icon: { display: "flex", color: color["--text-3"] },
  eventWords: { flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: space["--space-4"], overflow: "hidden", whiteSpace: "nowrap" },
  text: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
  fixed: { flex: "none" },
  who: { marginRight: space["--space-2"], fontWeight: type["--weight-medium"], color: color["--text-2"] },
  eventWhen: { flex: "none", color: color["--text-4"] },
});
