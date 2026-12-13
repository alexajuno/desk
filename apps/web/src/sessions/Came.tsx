// The card a chat opens on when desk started it from something that came in (the server's transcript.ts, Came): a
// Slack thread or DM, a mail thread, or a run of an automation with no agent. It says what "this" is in "check this out
// and fix it" wherever the chat opens, the Inbox's pane or the middle, where until 3 Nov only the Inbox showed the
// thread. It draws what Claude read, from the chat's first message: where it came from, the newest message with the
// earlier ones folded above it, and Open in Slack or Gmail ("A", the user, 3 Nov, on three mockups, over
// the whole thread and a quote on your first words; the desk issue "A chat from a Slack message, mail or event starts
// with its context, then we file the issue"). A followed thread's new messages, which woke the chat (the server's
// wakes.ts), are the same card where they came in its talk, "1 new message".
//
// A card of a chat that began from a Slack or mail thread before those left desk (2 Dec) still draws as it did; desk now
// starts a chat only from a Jira ticket or a pull request it follows, or an automation's run.
import * as stylex from "@stylexjs/stylex";
import { useLayoutEffect, useRef, useState } from "react";
import { FoldButton } from "../ui/FoldButton";
import { QuietButton } from "../ui/QuietButton";
import { githubMark, jiraMark, slackMark } from "../ui/icons";
import { sx } from "../ui/sx";
import { color, radius, space, type } from "../ui/tokens.stylex";
import type { Came } from "./live";
import { sent, whole } from "./time";
import { Button } from "../ui/Button";

const ENVELOPE = <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><rect x="1.75" y="3.25" width="12.5" height="9.5" rx="1.5" /><path d="M2.25 4l5.75 4.5L13.75 4" /></svg>;
const CLOCK = <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="8" r="5.75" /><path d="M8 5v3.25l2 1.25" /></svg>;
const OUT = <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"><path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" /></svg>;
const CARET = <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor"><path d="M3 1.5l4 3.5-4 3.5z" /></svg>;

const initial = (who: string) => who.trim().slice(0, 1).toUpperCase() || "?";
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

// at: when the chat's first message was sent, in ms, the time a run came.
export function CameCard({ came, at }: { came: Came; at?: number }) {
  const [open, setOpen] = useState(false);
  const run = came.source === "automation";
  const earlier = run ? 0 : came.said.length - 1;
  const shown = run || open ? came.said : came.said.slice(-1);
  const icon = run ? CLOCK : came.source === "mail" ? ENVELOPE : came.source === "jira" ? jiraMark(12) : came.source === "github" ? githubMark(12) : slackMark(12);
  const kind = run ? `Automation${at ? ` · ${sent(at)}` : ""}` : `${came.kind} · ${many(came.said.length, came.fresh ? "new message" : "message")}`;
  const where = came.source === "mail" ? "in Gmail" : came.source === "jira" ? "in Jira" : came.source === "github" ? "in GitHub" : "in Slack";
  const out = !came.link ? null : () => window.open(came.link, "_blank", "noopener");
  return (
    <div {...sx("came", c.card)}>
      <div {...stylex.props(c.head)}>
        <span {...stylex.props(c.icon)}>{icon}</span>
        <span {...stylex.props(c.place)}>{came.name}</span>
        <span {...stylex.props(c.kind)}>{kind}</span>
        <span {...stylex.props(c.spacer)} />
        {out && <Button variant="ghost" size="sm" xstyle={c.out} type="button" onClick={out} icon={OUT}>Open {where}</Button>}
      </div>
      {earlier > 0 && (
        <FoldButton open={open} caret={CARET} xstyle={c.more} onClick={() => setOpen(!open)}>
          {open ? `Fold ${earlier === 1 ? "the earlier message" : `the ${earlier} earlier messages`}` : `${many(earlier, "earlier message")}`}
        </FoldButton>
      )}
      {run ? shown.map((s, n) => (
        <div {...stylex.props(c.said)} key={n}>
          {s.who && <span {...stylex.props(c.from)}>{s.who}:</span>}
          <Folded text={s.text} xstyle={c.runText} />
        </div>
      )) : (
        <div {...stylex.props(c.msgs)}>
          {shown.map((s, n) => (
            <div {...stylex.props(c.msg)} key={n}>
              <span {...stylex.props(c.avatar)}>{initial(s.who)}</span>
              <div {...stylex.props(c.body)}>
                <div {...stylex.props(c.meta)}>
                  <span {...stylex.props(c.who)}>{s.who}</span>
                  <time {...stylex.props(c.at)} title={whole(s.at * 1000)}>{sent(s.at * 1000)}</time>
                </div>
                <Folded text={s.text} xstyle={c.text} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// A message folded at four lines with Show more, as your own long messages fold in the chat.
function Folded({ text, xstyle }: { text: string; xstyle: stylex.StyleXStyles }) {
  const ref = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    if (!all) setLong(el.scrollHeight > el.clientHeight + 1);
  }, [text, all]);
  return (
    <>
      <div ref={ref} {...stylex.props(xstyle, !all && c.fold)}>{text}</div>
      {long && <QuietButton kind="more" xstyle={c.show} onClick={() => setAll(!all)}>{all ? "Show less" : "Show more"}</QuietButton>}
    </>
  );
}

const c = stylex.create({
  card: {
    display: "flex",
    flexDirection: "column",
    gap: space["--space-10"],
    paddingTop: space["--space-10"],
    paddingInline: space["--space-12"],
    paddingBottom: space["--space-12"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-2"],
    borderRadius: radius["--radius-card"],
    backgroundColor: color["--bg-raised"],
  },
  head: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    minWidth: 0,
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-3"],
  },
  icon: { flex: "none", display: "flex", color: color["--text-2"] },
  place: {
    flex: "none",
    maxWidth: "50%",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-1"],
  },
  kind: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: type["--weight-regular"] },
  spacer: { flex: 1 },
  out: { flex: "none" },
  more: { alignSelf: "flex-start", marginLeft: 30 },
  msgs: { display: "flex", flexDirection: "column", gap: 14, marginTop: 0 },
  msg: { display: "flex", gap: space["--space-10"], minWidth: 0 },
  avatar: {
    flex: "none",
    display: "grid",
    placeItems: "center",
    width: 28,
    height: 28,
    borderRadius: "50%",
    backgroundColor: color["--avatar-session"],
    color: color["--on-fill"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
  },
  body: { flex: 1, minWidth: 0 },
  meta: { display: "flex", alignItems: "baseline", gap: space["--space-8"] },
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
  at: { fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "normal", color: color["--text-4"] },
  text: {
    marginTop: 2,
    fontFamily: type["--font"],
    fontSize: type["--font-size-md"],
    fontWeight: type["--weight-regular"],
    lineHeight: "22px",
    color: color["--text-1"],
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },
  said: { display: "flex", flexDirection: "column", gap: space["--space-2"], paddingLeft: space["--space-2"] },
  from: { fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "normal", color: color["--text-3"] },
  runText: {
    fontFamily: type["--font"],
    fontSize: type["--font-size-md"],
    fontWeight: type["--weight-regular"],
    lineHeight: "22px",
    color: color["--text-2"],
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },
  show: { alignSelf: "flex-start", marginTop: 2, marginRight: 0, marginBottom: 0, marginLeft: -8 },
  fold: { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 4, lineClamp: 4, overflow: "hidden" },
});
