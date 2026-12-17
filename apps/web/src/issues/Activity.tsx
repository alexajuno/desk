import * as stylex from "@stylexjs/stylex";
import { Fragment, useState, type ReactNode } from "react";
import { inMessage } from "../sessions/inMessage";
import { sent, whole } from "../sessions/time";
import { Words } from "../sessions/Words";
import { GLYPH } from "../ui/icons";
import { LineButton } from "../ui/LineButton";
import { Mention } from "../ui/Mention";
import { sx } from "../ui/sx";
import { Comment, CommentWhen, CommentWho, commentText, Face, ResolveButton, ThreadCard, ThreadFoot } from "../ui/Thread";
import { ReplyField } from "../ui/ReplyField";
import { color, space, type } from "../ui/tokens.stylex";
import { activityFor, type Entry, type Item } from "./activityFixture";

const MENTION = /(@claude\b)/;

function Said({ e }: { e: Entry }) {
  if (e.by === "claude") return <Words by="claude" text={e.body} xstyle={commentText.text} />;
  return (
    <div {...sx("reply body", commentText.text, s.plain)}>
      {e.body.split(MENTION).map((part, n) => (MENTION.test(part) ? <Mention key={n}>{part}</Mention> : <Fragment key={n}>{inMessage(part)}</Fragment>))}
    </div>
  );
}

function Event({ at, mark, children }: { at: number; mark: ReactNode; children: ReactNode }) {
  return (
    <div {...stylex.props(s.event)}>
      <span {...stylex.props(s.mark)}>{mark}</span>
      <span {...stylex.props(s.eventWords)}>{children}</span>
      <span {...stylex.props(s.eventWhen)} title={whole(at)}>{sent(at)}</span>
    </div>
  );
}

function Thread({ t, open, unfold, change }: { t: Extract<Item, { kind: "thread" }>; open: boolean; unfold: () => void; change: (next: Partial<typeof t>) => void }) {
  const [text, setText] = useState("");
  if (t.resolved && !open)
    return <LineButton onClick={unfold} icon={GLYPH.check} quote={t.comments[0].body.replace(/`/g, "")}>Resolved by you</LineButton>;
  const reply = () => {
    if (!text.trim()) return;
    change({ comments: [...t.comments, { by: "you", at: Date.now(), body: text.trim(), fresh: true }] });
    setText("");
  };
  return (
    <ThreadCard white rises={t.comments[0].fresh}>
      {t.comments.map((c, n) => (
        <Comment key={n} by={c.by} divided={n > 0} rises={c.fresh && n > 0}>
          <CommentWho>
            {c.by === "claude" ? "Claude" : "You"}
            <CommentWhen><span title={whole(c.at)}>{sent(c.at)}</span></CommentWhen>
            {n === 0 && <ResolveButton resolved={t.resolved} onClick={() => change({ resolved: !t.resolved })} />}
          </CommentWho>
          <Said e={c} />
        </Comment>
      ))}
      <ThreadFoot value={text} onChange={setText} onSend={reply} placeholder="Reply…" />
    </ThreadCard>
  );
}

export function Activity({ slug, created }: { slug: string; created: string }) {
  const [items, setItems] = useState(() => activityFor(slug, created));
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [text, setText] = useState("");
  const send = () => {
    if (!text.trim()) return;
    const now = Date.now();
    setItems((all) => [...all, { kind: "thread", id: `n${now}`, at: now, resolved: false, comments: [{ by: "you", at: now, body: text.trim(), fresh: true }] }]);
    setText("");
  };
  const ordered = [...items].sort((a, b) => a.at - b.at);
  return (
    <section {...sx("activity", s.activity)}>
      <h2 {...stylex.props(s.head)}>Activity</h2>
      <div {...stylex.props(s.list)}>
        {ordered.map((item) => {
          if (item.kind === "event")
            return item.what === "created"
              ? <Event key={item.id} at={item.at} mark={<Face by="you" />}><b {...stylex.props(s.who)}>You</b>created the issue</Event>
              : <Event key={item.id} at={item.at} mark={<span {...stylex.props(s.icon)}>{GLYPH.file}</span>}><b {...stylex.props(s.who)}>You</b>added {item.name}</Event>;
          return (
            <Thread key={item.id} t={item} open={opened.has(item.id)}
              unfold={() => setOpened((o) => new Set(o).add(item.id))}
              change={(next) => {
                if (next.resolved !== undefined) setOpened((o) => { const n = new Set(o); n.delete(item.id); return n; });
                setItems((all) => all.map((x) => (x.id === item.id && x.kind === "thread" ? { ...x, ...next } : x)));
              }} />
          );
        })}
        <ReplyField value={text} onChange={setText} onSend={send} placeholder="Leave a comment…" />
      </div>
    </section>
  );
}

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
  eventWords: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  who: { marginRight: space["--space-6"], fontWeight: type["--weight-medium"], color: color["--text-2"] },
  eventWhen: { flex: "none", color: color["--text-4"] },
});
