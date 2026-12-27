// A session's chat, in the middle of the screen, drawn as claude.ai draws a chat: replies stream in as Markdown, tool
// steps fold under one line, questions come as buttons, and the composer queues a message while Claude works (Enter)
// or stops it (Ctrl C). A chat opens to read, with desk's keys, unless nothing is said in it yet; I or Enter goes into
// the composer and Esc leaves it, as vim's modes. An issue's chat has tabs in its head, the issue and its
// Changes, each in the chat's place (Half.tsx); store/dock.ts says where each stands. Any chat shows its task list in the
// strip on its composer until every task is done (Strip.tsx).
import * as stylex from "@stylexjs/stylex";
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { cloneElement, createContext, Fragment, isValidElement, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import {
  AskOption, AskOther, Button, ChatPill, ComposerFoot, ComposerFrame, ComposerSpacer, ComposerText, FileButton, FoldHead, FootChip, FootPill, HeadTab, IconButton, PickHead, PickHint, PickId, PickLabel, PickList, PickRow, PickTitle, QuietButton, RoundButton, RunRow, Shimmer, StepBusy, StepLine, StepName, StepState, StepWhat, Thumb, ViewDot, createStore, useStore,
} from "luic";
import { postJson, reason } from "../api/http";
import { go } from "../app/nav";
import { splashUp, useSplash } from "../app/splash";
import { CLOSED, fold, KEY, type State } from "../lib/desk";
import { drawnBy, markdown } from "../lib/markdown";
import { enterSends, typing } from "../lib/keys";
import { phone } from "../lib/phone";
import { prime, seenPage, usePage } from "../api/page";
import { HeadStatus, Lands, Screens, StepButtons, Title, useStep, type IssuePageData } from "../issues/IssueView";
import { useLive as useIssueLive } from "../issues/useLive";
import { threadsUrl } from "../issues/followed";
import { folderMenu } from "../issues/menus";
import { setField, toClipboard } from "../issues/actions";
import { dock, type Layout, type Tab } from "../store/dock";
import { issues } from "../store/issues";
import { deskMark, GLYPH, ISSUES_ICON, RailIcon, small, StateIcon } from "../ui/icons";
import { Folded, FromCard } from "../ui/FromCard";
import { openMenu, toggled } from "../ui/menu";
import { toast } from "luic";
import { Answerer } from "./answering";
import { CameCard } from "./Came";
import { ChatRail, FROM, listed, marksOf, NavPill, reveal, yoursIn } from "./ChatNav";
import { ComposerInput, type ComposerBox } from "./ComposerInput";
import { openContext } from "./ContextCard";
import { halt, rising } from "./glide";
import { inMessage } from "./inMessage";
import { useEvenPace, useFadeIn } from "./pace";
import { clock, sent, whole, weekday } from "./time";
import { Half, hasCode, tabsOf, useCoded } from "./Half";
import { EditDiff } from "./EditDiff";
import { stepsOf, type PlanStep } from "../issues/Progress";
import { answeredBy, ClaudeAnswers, commentedOf, saidOf, YourComment, YourComments } from "./ReviewCards";
import * as opens from "./opening";
import { asks, cutOf, held as heldChats, live, renameChat, useLive, withRoots, type Ask, type Attachment, type Block, type Item, type LiveSession, type RootRun, type Status, type Task } from "./live";
import { openModels, slidingTo } from "./ModelPanel";
import { EFFORTS, effortName, loadModels, scale, tokens, type Runs as RunsShown } from "./models";
import { stopMate, planOf, useTeammates, type Teammates } from "./mates";
import { Strip, type Part } from "./Strip";
import { SudoBlock } from "./Sudo";
import { standing, STOP_ICON } from "./Teammates";
import { Countdown, Dictate } from "./Voice";
import { canTalk } from "./mic";
import { voice, type Ear } from "./voice";
import { forget as forgetOnDevice, keep as keepOnDevice, kept as keptOnDevice, type Kept as OnDevice } from "../sync/kept";
import { hold } from "../sync/newer";
import { media } from "../ui/media.stylex";
import { cls, join, sx } from "../ui/sx";
import { color, motion, part, radius, shadow, size, space, type } from "../ui/tokens.stylex";
import { FindButton } from "../ui/Page";
import { BarApps } from "../frame/Apps";
import { LiveDot } from "luic";
import { type About, guideOf } from "./guides";

// The chat that takes the cursor: the one openSession opened. It takes it as it comes on screen, which a view transition
// can make a frame or more after the address changes, or at once when it is there already (SessionView says where).
const wantsFocus = observable.box<{ id: string; type: boolean } | null>(null);

// Open a session's chat in the middle: its issue's page when it has one, which shows the chat with the issue in its
// head. It opens to read, unless nothing is said in it yet ("unless i open an empty chat, don't focus on composer", the user,
// 21 Oct). type: in its composer all the same, as Ctrl ⇧ L asks (Half.tsx, showChat).
export function openSession(id: string, slug?: string | null, type = false) {
  slug ??= issues.issueOf(id);
  go(slug ? `/issue/${slug}` : `/sessions/${id}`);
  runInAction(() => wantsFocus.set({ id, type }));
}

// I, as vim's insert: the cursor back into the composer of the chat in the middle, or of the one the Inbox shows. False
// when no chat is there.
export function focusComposer() {
  const box = document.querySelector<HTMLElement>(".dock .composer-input, .harness .composer-input, .chat-open .composer-input, .chat-open [data-ui=composer] textarea");
  box?.focus();
  return Boolean(box);
}

export function sendNowHere() {
  const box = [...document.querySelectorAll<HTMLElement>(".dock [data-ui=composer], .harness [data-ui=composer], .chat-open [data-ui=composer]")].find((el) => el.checkVisibility());
  return box ? !box.dispatchEvent(new Event("send-now", { cancelable: true })) : false;
}

export function pressMic(held: boolean) {
  const mic = [...document.querySelectorAll<HTMLElement>(".voice-btn")].find((el) => el.checkVisibility());
  if (mic && !held) mic.click();
  return Boolean(mic);
}

const made = new Set<string>();

// New session: an agent chat, in the middle. Its page is the harness's (harness/SessionPage.tsx).
// A draft waits typed in its composer.
export async function newSession(draft = "") {
  const id = await makeSession(draft);
  if (id) go(`/sessions/${id}`);
}

export async function makeSession(draft: string): Promise<string | null> {
  const res = await postJson("/sessions/new");
  if (!res.ok) {
    toast(await reason(res));
    return null;
  }
  const { id } = await res.json();
  made.add(id);
  if (!draft) carryUnsent(id);
  else if (!drafts()[id]) keepDraft(id, draft);
  runInAction(() => wantsFocus.set({ id, type: false }));
  return id;
}

// The issue page of the chat in the middle, as its conversation last fetched it, which the bar on top of the composer
// reads too: one fetch for both.
const chatPage = observable.box<IssuePageData | null>(null, { deep: false });

// A change of layout moves as one piece, through the browser's view transitions: the issue page shrinks away as its
// chat rises in the middle (dock.css says how). Where the browser has none, or motion is turned down, it changes at
// once, and so does the first one, under the splash, where nothing was seen to move from: the page then drew whole only
// after a third of a second's glide (25 Oct). A chat's views change in place, with no move.
const still = matchMedia("(prefers-reduced-motion: reduce)");
let moving: Promise<void> | null = null; // the move on screen, which the issue's own slide in waits for
function move(next: Layout, change: () => void) {
  if (next === dock.layout || !document.startViewTransition || still.matches || splashUp()) return change();
  const began = performance.now();
  const t = document.startViewTransition(() => flushSync(change));
  t.updateCallbackDone.then(() => opens.moved(began, performance.now()), () => {});
  const done = moving = t.finished.catch(() => {}).then(() => { if (moving === done) moving = null; });
}

// What the page on screen asks for (the frame calls it as the address changes): an issue page's chat comes alone, on
// Chat.
export function arrange(session: string | null) {
  move(dock.layoutAfter(session), () => dock.arrange(session));
}

export const Dock = observer(function Dock() {
  const id = dock.center ? dock.session : null;
  useLayoutEffect(() => {
    document.documentElement.classList.toggle("chat-center", Boolean(id));
  }, [id]);
  return (
    <aside {...sx("dock", fr.dock, Boolean(id) && fr.shown)} style={FILL} aria-hidden={!id}>
      {id ? <SessionView key={id} id={id} /> : null}
    </aside>
  );
});

// The pill the chat you left waits as, at the bottom right: its title and whether it works. A click takes you back to it.
export const DockPill = observer(function DockPill() {
  const shown = dock.pill && !dock.center ? dock.session : null;
  const s = useLive(shown, false);
  if (!s) return null;
  return (
    <ChatPill dot={<Dot s={s} />} title={s.meta?.title ?? "Session"}
      onOpen={() => openSession(s.id, s.meta?.issue?.slug)} onDismiss={() => dock.dismiss()} />
  );
});

const Dot = observer(function Dot({ s }: { s: LiveSession }) {
  const state = s.asks.some((a) => !a.input.ran && !a.input.looking) ? "asks" : s.working ? "working" : s.connected ? "idle" : "off";
  return <LiveDot state={state} title={{ asks: "Waiting for you", working: "Working", idle: "Idle", off: "Connecting…" }[state]} />;
});

// Nothing said in the chat yet, by either side.
// The messages that asked something, yours and those that came from a thread: as drawn, which the rows far from the view
// are not (Conversation), and as counted, which they all are; a queued one has asked nothing yet.
const asked = (view: HTMLElement) => [...view.querySelectorAll<HTMLElement>(".convo .you:not(.queued), .convo .came")];
const askedIn = (s: LiveSession) =>
  s.items.filter(asks).length - s.askedOlder + s.pending.filter((p) => !p.lost && !(s.working && p.mid)).length;
// The chat's scroller, which its rows' list scrolls (Conversation).
const ScrollParent = createContext<HTMLElement | null>(null);
// What the scroller holds under the conversation's rows: the conversation's own padding, and the foot.
const below = (view: HTMLElement) =>
  parseFloat(getComputedStyle(view.firstElementChild!).paddingBottom) + (view.lastElementChild as HTMLElement).offsetHeight;
const SETTLE = 500; // ms after you send in which the view moving up is the composer emptying, not you (SessionView)
const CLIMB = 150;
const SAID_MARGIN = 16; // where a jump leaves your message, under the view's top (dock.css, scroll-margin-top)
const quiet = (s: LiveSession) => !s.items.length && !s.pending.length && !s.working;

// A chat as the middle shows it; the Inbox draws one in its right pane too.
export function SessionView({ id }: { id: string }) {
  return <ChatView s={useLive(id)!} />;
}

export const ChatView = observer(function ChatView({ s, own = false }: { s: LiveSession; own?: boolean }) {
  const id = s.id;
  useSplash(!s.loaded); // desk opening on a chat shows it with its conversation, never "Connecting…"
  useLayoutEffect(() => opens.mounted(id), [id]);
  useEffect(() => { if (s.loaded) opens.drawn(id, heldChats()); }, [id, s.loaded]);
  const scroller = useRef<HTMLDivElement | null>(null);
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const scrollRef = useCallback((el: HTMLDivElement | null) => { scroller.current = el; setScrollEl(el); }, []);
  const stuck = useRef(true); // following the bottom, as new words come
  const follows = usePage<{ follow_replies: boolean }>("/api/settings").data?.follow_replies ?? false;
  const toLatest = useRef(follows);
  toLatest.current = follows;
  // Not following it, which the Jump to latest pill says, "fresh" once words came below, which its dot says.
  const [away, setAway] = useState<false | "quiet" | "fresh">(false);
  const m = s.meta;
  // Your messages, for the rail on a long chat's right edge, or the pill above a phone's composer (ChatNav.tsx).
  const marks = useMemo(() => marksOf(s.items), [s.items]);
  const nav = yoursIn(marks) >= FROM ? (phone.matches ? "pill" : "rail") : null;
  // The chat in the middle, rather than the Inbox's pane showing the same chat.
  const docked = dock.center && dock.session === id;
  const begins = own && (s.loaded ? Boolean(m?.chat && !m.issue && !m.lead) && quiet(s) : made.has(id));
  const beginsNow = useRef(begins);
  beginsNow.current = begins;
  const rested = useRef<number | null>(null);
  useLayoutEffect(() => {
    const from = rested.current, box = scroller.current!.querySelector<HTMLElement>("[data-ui=composer]")!;
    if (begins || from === null) return;
    rested.current = null;
    const by = from - box.getBoundingClientRect().top;
    if (!still.matches) box.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], { duration: 360, easing: getComputedStyle(box).getPropertyValue("--ease-glide") });
  }, [begins]);
  const mine = guideOf(m?.agent);
  useEffect(() => { if (!s.working) mine?.settled(); }, [mine, s.working]);
  const page = chatPage.get(), here = m?.issue && page?.issue.slug === m.issue.slug ? page : null;
  // The chat in the middle, or on a page of its own (own), may be on another of its tabs, which then takes the chat's
  // place (Half.tsx). A chat nothing is said in has none.
  const tabbed = (docked || own) && Boolean(m?.chat || m?.lead || !quiet(s));
  const kept = tabbed ? dock.tabs[id] : undefined;
  useCoded(id, tabbed && s.greeted > 0, s.results.size, s.working);
  const tab = kept && tabsOf(Boolean(here), hasCode(id)).includes(kept) ? kept : undefined;
  const mates = useTeammates(s);
  const lead = useLive(tab === "changes" && m?.lead ? m.lead : null, false);
  const teams = Boolean(mates?.list.length);
  const steps = teams ? mates!.steps : s.complete ? stepsOf(s.items, s.results) : planOf(s.plan);
  const planOn = steps.length > 0 && (teams || steps.some((step) => step.state !== "done"));

  // Only the reader scrolling up lets go of the end, and coming back near it takes it again. A chat opened cold grows
  // as its pictures load, between a scroll to its end and that scroll's own event, which then finds it far from the
  // end though nobody moved: measured alone, it stopped such a chat 888px short (31 Oct).
  const lastTop = useRef(0);
  const climbed = useRef(-Infinity);
  const finger = useRef(0);
  const climbs = (up: boolean) => { if (up) climbed.current = performance.now(); };
  const atEnd = useRef(true); // where the last scroll left the view, which a message you send reads (below)
  const sentAt = useRef(0); // when a message you sent from the end took the view down to it
  const onScroll = () => {
    const el = scroller.current!;
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight, end = gap < 80, short = toLatest.current && gap > 1;
    if (rising(el) || (short && performance.now() - climbed.current < CLIMB)) stuck.current = false; // J, K and the rest, up (glide.ts)
    else if (end) stuck.current ||= !short || el.scrollTop >= lastTop.current;
    // The composer emptying as you send a message that wrapped shrinks the foot, which pulls the view up a few px as the
    // message comes below: that is no reader scrolling up (below).
    else if (el.scrollTop < lastTop.current && performance.now() - sentAt.current > SETTLE) stuck.current = false;
    lastTop.current = el.scrollTop;
    atEnd.current = end;
    setAway((a) => (stuck.current && end ? false : a || "quiet"));
  };
  // The pill takes the chat to its end. It jumps there, and leaves the keys on the conversation as the pill goes. The messages sent so far count as
  // read from then on, so follow keeps to the end: holding at the last one, it would call the pill back at once, as
  // the pill's going shrinks the foot.
  const toEnd = () => {
    const el = scroller.current!;
    heldAtOpen.current = askedIn(s);
    stuck.current = true;
    setAway(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "instant" });
    el.focus({ preventScroll: true });
  };
  // A reply is read from its top, from the message that asked for it ("we gotta read the response msg from where we last
  // seen it right? which is the msg user just typed", the user, 16 Nov): the view follows the words coming only until
  // the last message you sent, or that came from a thread, since the chat opened reaches its top, and leaves the rest
  // below, which the pill, Ctrl End and Shift G go to. What the chat held as it opened it follows to the end, its
  // pictures loading included.
  const heldAtOpen = useRef<number | null>(null); // how many such messages the chat held as it loaded
  const early = useRef(!s.open);
  useLayoutEffect(() => {
    if (!s.loaded || (heldAtOpen.current !== null && !early.current)) return;
    heldAtOpen.current = askedIn(s);
    if (s.open) early.current = false;
  }, [s.loaded, s.greeted]);
  const follow = () => {
    const el = scroller.current!;
    if (!stuck.current || rising(el)) return;
    const end = el.scrollHeight - el.clientHeight;
    // The newest such message is drawn while the view is near it; once it is not, the view has passed it, and stays.
    const fresh = !toLatest.current && heldAtOpen.current !== null && askedIn(s) > heldAtOpen.current, from = fresh ? asked(el).at(-1) : undefined;
    const top = !fresh ? end : from ? from.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - SAID_MARGIN : el.scrollTop;
    if (top < end) setAway("fresh");
    el.scrollTo({ top: Math.max(el.scrollTop, Math.min(end, top)) });
  };
  // A message you send from the end takes the view down to it, since what Claude does first is read next; sent while
  // reading further up, it leaves you there ("i only wanna jump if i read at the bottom already and i just typed the
  // msg", the user, 17 Nov). Follow then holds it at your message as the reply comes. The list may not have drawn it
  // yet, so the jump is to the end.
  const sentKey = s.pending.at(-1)?.key;
  const seen = useRef(new Set(s.pending.map((p) => p.key)));
  useLayoutEffect(() => {
    if (!sentKey || seen.current.has(sentKey)) return;
    seen.current.add(sentKey);
    if (!atEnd.current) return;
    const el = scroller.current!;
    sentAt.current = performance.now();
    halt();
    stuck.current = true;
    setAway(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "instant" });
  }, [sentKey]);
  const streamed = s.partial.reduce((n, b) => n + b.text.length, 0);
  useLayoutEffect(follow, [s.items.length, streamed, s.pending.length, s.asks.length, s.working, s.loaded, follows]);
  useEffect(() => {
    if (!stuck.current) setAway((a) => a && "fresh");
  }, [s.items.length, streamed]);
  // A reply that streams grows the conversation, and a composer that grows or a question card that comes grows the
  // foot over its end: either way the view follows it while it was at the bottom, as far as follow goes. The view itself changes size only
  // with the window.
  useEffect(() => {
    const el = scroller.current!;
    // A reply that grows under a view held still moves the end away with no scroll, so each change in size checks it too.
    const keep = new ResizeObserver(() => {
      follow();
      if (beginsNow.current) rested.current = el.querySelector("[data-ui=composer]")!.getBoundingClientRect().top;
      atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    });
    keep.observe(el);
    keep.observe(el.firstElementChild!); // the conversation itself, as words stream and steps unfold
    keep.observe(el.lastElementChild!); // the foot: the composer and any question card
    return () => keep.disconnect();
  }, []);

  // The chat openSession opened takes the cursor once it knows whether anything is said in it: an empty one in its
  // composer, any other in its conversation, to read first, where Space scrolls it and Enter goes into the composer
  // (Frame).
  const wants = wantsFocus.get();
  // Asked to type, it takes the cursor at once, with no wait for the conversation to load, which it does not need to
  // know.
  const take = wants?.id === id ? (wants.type ? "type" : s.loaded ? (quiet(s) ? "type" : "read") : null) : null;
  useEffect(() => {
    const el = scroller.current!;
    if (!take || !el.closest(".dock, .harness")) return;
    const done = () => runInAction(() => wantsFocus.set(null));
    if (take === "read") { (el.querySelector<HTMLElement>(".dock-foot input[type=password]") ?? el).focus({ preventScroll: true }); return done(); }
    const box = () => el.querySelector<HTMLElement>(".composer-input");
    if (box()) { box()!.focus(); return done(); }
    // The composer's editor may be drawn a frame later.
    const frame = requestAnimationFrame(() => { box()?.focus(); done(); });
    return () => cancelAnimationFrame(frame);
  }, [take]);

  // The composer lies over the conversation's end, as claude.ai's does: the foot sticks to the bottom of the view, and
  // the conversation runs on behind it (dock.css). Another tab hides the chat under its head, which keeps its place.
  return (
    <div {...stylex.props(fr.split)}>
      <div {...sx("session-view", fr.view, tab ? fr.viewCovered : fr.viewFull)}>
        {begins ? own && <header {...stylex.props(fr.head, fr.headBegins)}><BarApps /><FindButton /></header> : <ChatHead s={s} docked={docked} tabbed={tabbed} inInbox={!docked && !own} />}
        <div {...sx("dock-scroll", fr.scroll, Boolean(tab) && fr.gone)} ref={scrollRef} onScroll={onScroll} tabIndex={-1}
          onWheel={(e) => climbs(e.deltaY < 0)} onKeyDown={(e) => climbs(e.key === "PageUp" || (e.key === " " && e.shiftKey))}
          onTouchStart={(e) => { finger.current = e.touches[0]!.clientY; }}
          onTouchMove={(e) => { climbs(e.touches[0]!.clientY > finger.current); finger.current = e.touches[0]!.clientY; }}>
          <div {...sx("convo", fr.convo, begins && fr.convoBegins)}>
            {begins ? <div aria-hidden="true" {...stylex.props(fr.mark)}>{deskMark(336)}</div>
              : !s.loaded ? <p {...stylex.props(fr.empty, fr.late)}>Connecting…</p>
              : quiet(s) ? <p {...stylex.props(fr.empty)}>{m?.agent ? `Talk to ${m.agent}.`
                : m?.chat && m.issue ? "This issue's chat. Write to carry the issue on: it starts from the issue's document."
                : m?.chat ? "Start with @ and a name to talk to an agent."
                : m?.bare ? ""
                : "Nothing said yet."}</p>
              : null}
            <ScrollParent.Provider value={scrollEl}>
              {m?.issue ? <IssueConversation s={s} slug={m.issue.slug} /> : <Conversation s={s} page={null} slug={null} />}
            </ScrollParent.Provider>
          </div>
          <div {...sx("dock-foot", fr.foot, begins && fr.footBegins)} style={begins ? undefined : FILL}>
            {away && (
              <FootPill left={nav === "pill"} onClick={toEnd}>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M8 3v10M3.5 8.5L8 13l4.5-4.5" /></svg>
                Jump to latest
                {away === "fresh" && <ViewDot inline />}
              </FootPill>
            )}
            {nav === "pill" && <NavPill view={scroller} marks={marks} />}
            {s.asks.map((a) => <AskCard key={a.id} s={s} ask={a} />)}
            {here && !s.asks.length && <LandsCard data={here} />}
            <Composer s={s} mates={teams ? mates : null} steps={planOn ? steps : []} live={s.working || Boolean(mates?.working)} inInbox={!docked && !own} begins={begins} />
          </div>
        </div>
        {nav === "rail" && <ChatRail view={scroller} marks={marks} covered={Boolean(tab)} />}
      </div>
      {tab && <Answerer value={lead ?? s}><Half tab={tab} session={id} taken={s.results.size} here={here} /></Answerer>}
    </div>
  );
});


// The chat's head: its issue's status and title, and at its right the issue's tabs (TabButton), then the issue's next
// step, Go or Approve (1 Nov: "the approve button is not there, but i have to tab to issue"); the Inbox, which shows a
// chat without its head, has its own. Where its work stands is in its task list, in the strip on its composer (Strip.tsx). A chat with no issue shows its folder, which only an issue's Properties would
// show otherwise. Whether the chat works shows in the chat itself, its Working… line and its stop button (28 Oct: "the
// header in chat interface looks kinda tight").
const ChatHead = observer(function ChatHead({ s, docked, tabbed, inInbox }: { s: LiveSession; docked: boolean; tabbed: boolean; inInbox: boolean }) {
  const m = s.meta;
  const page = chatPage.get(), here = m?.issue && page?.issue.slug === m.issue.slug ? page : null;
  if (m?.lead) return <MateHead s={s} tabbed={tabbed} inInbox={inInbox} />;
  return (
    <header {...sx("dock-head", fr.head, inInbox && fr.gone)}>
      {here && <HeadStatus issue={here.issue} />}
      <div {...sx("dock-title", fr.title)}>
        {m?.issue ? <>
          {issues.idOf(m.issue.slug) && <span {...stylex.props(fr.headId)}>{issues.idOf(m.issue.slug)}</span>}
          <Title line title={m.issue.title} save={(t) => setField(m.issue!.slug, "title", t)} xstyle={[fr.titleInput, fr.afterId]} />
        </>
          : m?.chat ? <Title line title={m.title} save={(t) => renameChat(s.id, t)} xstyle={fr.titleInput} />
          : <span {...stylex.props(fr.titleText)}>{m?.title ?? ""}</span>}
        {!m?.issue && startsIn(s) && <span title={startsIn(s)} {...stylex.props(fr.folder)}>{startsIn(s)}</span>}
      </div>
      {tabbed && (
        <span role="tablist" aria-label="Views" data-session={s.id} {...sx("head-tabs", fr.tabs)}>
          {tabsOf(Boolean(here), hasCode(s.id)).map((tab, at) => <TabButton key={tab ?? "chat"} id={s.id} tab={tab} at={at + 1} />)}
        </span>
      )}
      {here && docked && <HeadStep data={here} />}
      <FindButton />
    </header>
  );
});

const BACK = (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 4L6 8l4 4" /></svg>
);

const MateHead = observer(function MateHead({ s, tabbed, inInbox }: { s: LiveSession; tabbed: boolean; inInbox: boolean }) {
  const m = s.meta!;
  const back = () => openSession(m.lead!, m.lead_issue);
  return (
    <header {...sx("dock-head", fr.head, fr.mateHead, inInbox && fr.gone)}>
      <div {...stylex.props(fr.mateTitle)}>
        <QuietButton kind="head" xstyle={fr.mateBack} title="Back to the lead chat" onClick={back}>{BACK}Lead chat</QuietButton>
        <span {...stylex.props(fr.mateName)}>{m.teammate}</span>
        {m.runs && <span {...stylex.props(fr.mateModel)}>{m.runs.name}</span>}
        <MateState s={s} />
      </div>
      {tabbed && (
        <span role="tablist" aria-label="Views" data-session={s.id} {...sx("head-tabs", fr.tabs)}>
          {tabsOf(false, hasCode(s.id)).map((tab, at) => <TabButton key={tab ?? "chat"} id={s.id} tab={tab} at={at + 1} />)}
        </span>
      )}
      <QuietButton kind="head" title="Stop teammate" onClick={() => void stopMate(m.lead!, m.teammate!).then((ok) => ok && back())}>{STOP_ICON}<span {...stylex.props(fr.mateStopText)}>Stop teammate</span></QuietButton>
    </header>
  );
});

const MateState = observer(function MateState({ s }: { s: LiveSession }) {
  useTick(s.working);
  return (
    <span {...stylex.props(fr.mateState)}>
      <StateIcon state={standing(s.working)} />
      {s.working ? `Working${Date.now() - s.since >= 1000 ? ` ${elapsed(s.since)}` : ""}` : "Idle"}
    </span>
  );
});

// The issue's next step at the head's right, only while it is a click: Go on a plan, Approve on a last report. Open chat,
// the step while the issue's turn is said in its chat, has no button here, in that chat. The Inbox's pane, which shows
// an issue's chat without this head, puts it in its own top bar (inbox/InboxPage.tsx).
export const HeadStep = observer(function HeadStep({ data }: { data: IssuePageData }) {
  const { p, step, trust, act } = useStep(data);
  if (landsShown(data)) return null; // Approve is on the card above the composer
  return (
    <div {...sx("chat-acts", fr.acts)}>
      <StepButtons p={p} step={step} trust={trust} act={act} xstyle={fr.headStep} />
    </div>
  );
});

// The step at the head of the chat a box is in, which Ctrl Enter presses from the box while it is empty, as from the
// chat itself (Frame.tsx).
function pressStep(box: HTMLElement) {
  const step = box.closest(".session-view")?.querySelector<HTMLButtonElement>(".chat-acts .step:not(:disabled), .land-card .step:not(:disabled)");
  step?.click();
  return Boolean(step);
}

// --- the conversation ------------------------------------------------------------------------------------------------

const FIRST = 1_000_000;
const COLUMN = 760;
const MANY = 400;

function guessOf(r: Row, width: number): number {
  const words = "item" in r && (r.kind === "text" || r.kind === "you" || r.kind === "thought") ? r.item.text ?? "" : null;
  if (words === null) return r.kind === "shots" ? 124 : 42;
  const across = Math.max(30, Math.min(COLUMN, width - 32) / (r.kind === "you" ? 9 : 7));
  return 42 + words.split("\n").reduce((n, line) => n + (line.trim() ? Math.ceil(line.length / across) * 23 : 8), 0) + ("shots" in r && r.shots ? 124 : 0);
}

type Section = "Plan" | "Result";
const keyOf = (r: Row) => ("item" in r ? r.item.key : r.key);
type Row =
  | { kind: "you"; item: Item }
  | { kind: "text"; item: Item; shots?: Shot[] }
  | { kind: "shots"; key: string; shots: Shot[] }
  | { kind: "note"; item: Item }
  | { kind: "thought"; item: Item }
  | { kind: "came"; item: Item }
  | { kind: "mate"; item: Item }
  | { kind: "steps"; key: string; items: Item[] }
  | { kind: "sent"; key: string; section: Section }
  | { kind: "answers"; key: string; threads: string[]; at?: number };

// What a session's command sent of its issue's document: the sections it PUT at their address, once it ran and desk
// took them (a refusal answers with its "detail", api.ts).
const SECTION = /\/api\/issues\/([^/\\"'\s]+)\/sections\/(Plan|Result)\b/g;
function sentBy(tool: Item, result: Item | undefined, slug: string | null): Section[] {
  if (!slug || !result || result.error || result.text?.includes('"detail"') || !/-X\s*PUT\b|--request\s+PUT\b/.test(tool.input ?? "")) return [];
  return [...(tool.input ?? "").matchAll(SECTION)].filter((m) => m[1] === slug).map((m) => m[2] as Section);
}

// Claude Code's task tools, whose list the chat draws (issues/Progress.tsx), so the chat's own flow leaves them out, as
// claude.ai does.
const TASK_TOOLS = new Set(["TodoWrite", "TaskCreate", "TaskUpdate", "TaskGet", "TaskList"]);

type Shot = { src: string; name: string };

const PICTURE_FILE = /\.(?:png|jpe?g|gif|webp)$/i;
const fromHome = (path: string) => path.replace(/^\/(?:home\/[^/]+|root)(?=\/)/, "~");

function shotsIn(items: Item[], results: Map<string, Item>, session: string, running: boolean) {
  const under = new Map<string, Shot[]>(), alone = new Map<number, Shot[]>();
  const add = <K,>(map: Map<K, Shot[]>, key: K, shots: Shot[]) => map.set(key, [...(map.get(key) ?? []), ...shots]);
  const turn = (from: number, to: number) => {
    const over = to < items.length || !running;
    const last = items.slice(from, to).filter((i) => i.t === "text").at(-1);
    const placed: { tool: Item; count: number; reply?: Item }[] = [];
    let next: Item | undefined;
    for (let n = to - 1; n >= from; n--) {
      const item = items[n];
      if (item.t === "text") next = item;
      const count = item.t === "tool" && !item.yours ? results.get(item.id!)?.images : 0;
      const reply = next ?? (over ? last : undefined);
      if (count && (reply || over)) placed.unshift({ tool: item, count, reply });
    }
    const readAgain = (tool: Item) => (tool.name === "Read" && PICTURE_FILE.test(tool.file ?? "") ? tool.file! : null);
    const latest = new Map(placed.flatMap(({ tool }) => (readAgain(tool) ? [[readAgain(tool)!, tool.id!] as const] : [])));
    for (const { tool, count, reply } of placed) {
      if (readAgain(tool) && latest.get(readAgain(tool)!) !== tool.id) continue;
      if (reply && tool.file && [...drawnBy(reply.text ?? "")].some((p) => fromHome(p) === fromHome(tool.file!))) continue;
      const name = tool.file?.split("/").pop() ?? tool.name ?? "Image";
      const shots = Array.from({ length: count }, (_, i) => ({ src: `/api/live/${session}/shot/${tool.id}/${i}`, name }));
      if (reply) add(under, reply.key, shots);
      else add(alone, to, shots);
    }
  };
  let from = 0;
  items.forEach((item, n) => {
    if (!item.opens || n === from) return;
    turn(from, n);
    from = n;
  });
  turn(from, items.length);
  return { under, alone };
}

// The items in the order drawn, the tool steps between two replies folded into one row. A step that sent
// the issue its plan, or in an older chat its card, leaves the fold and shows as what it sent.
function rowsOf(items: Item[], results: Map<string, Item>, slug: string | null, session: string, running = false): Row[] {
  const rows: Row[] = [];
  const { under, alone } = shotsIn(items, results, session, running);
  const flush = (n: number) => {
    const shots = alone.get(n);
    if (shots) rows.push({ kind: "shots", key: `${items[n - 1].key}:shots`, shots });
  };
  for (const [n, item] of items.entries()) {
    flush(n);
    const bash = item.t === "tool" && item.name === "Bash";
    const sent = bash ? sentBy(item, results.get(item.id!), slug) : [];
    // The session's answers on diff threads, one card for those in a row, as Changes shows them (ReviewCards.tsx).
    const answered = bash ? answeredBy(item, results.get(item.id!), session) : [];
    if (answered.length) {
      const last = rows[rows.length - 1];
      if (last?.kind === "answers") last.threads = [...new Set([...last.threads, ...answered])];
      else rows.push({ kind: "answers", key: `${item.key}:answers`, threads: answered, at: item.at });
      continue;
    }
    if (sent.length) {
      for (const section of sent) rows.push({ kind: "sent", key: `${item.key}:${section}`, section });
      continue;
    }
    if (item.t === "tool" && TASK_TOOLS.has(item.name ?? "")) continue;
    if (item.t === "note" && item.kind === "done") continue;
    if (item.t === "thinking") {
      if (item.text?.trim()) rows.push({ kind: "thought", item });
      continue;
    }
    if (item.t === "tool") {
      const last = rows[rows.length - 1];
      if (last?.kind === "steps") last.items.push(item);
      else rows.push({ kind: "steps", key: item.key, items: [item] });
    } else if (item.t === "text") rows.push({ kind: "text", item, shots: under.get(item.key) });
    else if (item.t === "you" || item.t === "note" || item.t === "came" || item.t === "mate") rows.push({ kind: item.t, item } as Row);
  }
  flush(items.length);
  return rows;
}

// An issue's chat: its conversation, with the plan its session sent, and an older chat's card, drawn from the issue's
// page, kept current as the issue's page is.
const IssueConversation = observer(function IssueConversation({ s, slug }: { s: LiveSession; slug: string }) {
  const { data, reload } = usePage<IssuePageData>(`/api/page/issue/${slug}`, `${issues.files.get(slug) ?? 0}`);
  useIssueLive(data, reload);
  useEffect(() => { void prime(threadsUrl(slug)); }, [slug]);
  const page = data?.issue.slug === slug ? data : null;
  useEffect(() => {
    runInAction(() => chatPage.set(page));
    return () => runInAction(() => chatPage.set(null));
  }, [page]);
  return (
    <>
      <ContextFold page={page} />
      <Conversation s={s} page={page} slug={slug} />
    </>
  );
});

// The issue's Context, what you asked, as the chat's first message, folded to its first line as the steps are: the chat
// holds the whole flow from its start (27 Oct).
const ContextFold = observer(function ContextFold({ page }: { page: IssuePageData | null }) {
  const [open, setOpen] = useState(false);
  const html = page?.context_html ?? "";
  const first = useMemo(() => new DOMParser().parseFromString(html, "text/html").body.textContent?.trim().split("\n")[0] ?? "", [html]);
  if (!html.trim()) return null;
  return (
    <div {...stylex.props(st.fold, st.rises)}>
      <FoldHead open={open} wide onClick={() => setOpen(!open)}>
        <span {...stylex.props(st.contextName)}>Context</span>
        {!open && <span {...stylex.props(st.contextFirst)}>{first}</span>}
      </FoldHead>
      {open && <div {...sx("reply body context-body", rp.reply, rp.context)} dangerouslySetInnerHTML={{ __html: html }} />}
    </div>
  );
});

const Conversation = observer(function Conversation({ s, page, slug }: { s: LiveSession; page: IssuePageData | null; slug: string | null }) {
  const details = usePage<{ command_details: boolean }>("/api/settings").data?.command_details ?? true;
  const sends = s.results.size; // a send shows as what it sent once desk's answer to it is in
  // One sent while Claude was idle started the reply streaming now, so it goes above it, with any sent before it; those
  // queued since go below.
  const starts = s.pending.reduce((n, p, i) => (p.mid ? n : i + 1), 0);
  const tail = s.working && !starts; // the last fold is the reply's own, and takes its tool calls streaming now
  // Only the rows that draw something, as the list wants every row to have a height.
  const [from, setFrom] = useState(() => (s.items.length > MANY ? s.items[cutOf(s.items)].key : null));
  const items = useMemo(() => withRoots(from ? s.items.slice(Math.max(0, s.items.findIndex((i) => i.key === from))) : s.items, s.ran, !from && s.complete),
    [s.items, s.ran, s.complete, from]);
  const rows = useMemo(() => rowsOf(items, s.results, slug, s.id, tail).filter((r) => r.kind !== "came" || r.item.came),
    [items, sends, slug, tail]); // eslint-disable-line react-hooks/exhaustive-deps
  // Desk keeps only the latest plan and card, which show at their last send; an earlier send is a line.
  const latest: Record<Section, number> = { Plan: -1, Result: -1 };
  rows.forEach((r, n) => { if (r.kind === "sent") latest[r.section] = n; });
  // A reply streaming now: its words show as they come, its tool calls join the last fold.
  const liveSteps = s.partial.filter((b) => (b.kind === "tool_use" && !TASK_TOOLS.has(b.name ?? "")) || b.kind === "thinking");
  const liveText = s.partial.filter((b) => b.kind === "text");
  const last = rows[rows.length - 1];
  const lastQueued = s.working ? s.pending.filter((p) => p.mid && !p.lost).at(-1) : undefined; // Send now goes under it
  // A long chat's rows are drawn only near the view, by react-virtuoso in the chat's own scroller (17 Nov: every row
  // drawn at once made a chat of thousands slow to open and to scroll); the jumps to a row out of it go through listed.
  // The list opens on its last row, past it by what lies under it, so at the scroller's end: lined up with the view's
  // bottom alone it sat behind the composer, which follow took for the reader scrolling up. Only the list knows its
  // rows' heights to open there, follow scrolling to an end it had only guessed.
  const view = useContext(ScrollParent), list = useRef<VirtuosoHandle>(null);
  useLayoutEffect(() => {
    if (!view || !list.current) return;
    listed.set(view, {
      session: s,
      list: list.current,
      index: new Map(rows.map((r, n) => [keyOf(r), n])),
      yours: rows.flatMap((r, n) => (r.kind === "you" ? [n] : [])),
    });
  });
  const you = (p: (typeof s.pending)[number]) => (
    <You key={p.key} {...saidTo(s, p.text)} thumbs={p.attached.filter((a) => a.url).map((a) => a.url!)} files={p.attached.filter((a) => !a.url).map((a) => a.name)} queued={s.working && p.mid && !p.lost} lost={p.lost} onSend={() => void s.resend(p)}
      onSendNow={p === lastQueued ? () => void s.sendNow("", []) : undefined} />
  );
  const editable = useMemo(() => editableIn(s.items), [s.items]);
  const brief = s.meta?.lead && (s.items[0]?.t === "mate" || s.items[0]?.t === "you") ? s.items[0].key : null;
  const row = (r: Row, n: number) => {
    if ((r.kind === "you" || r.kind === "mate") && r.item.key === brief) return <AgentCard key={r.item.key} name="Lead" kind="brief" text={r.item.text ?? ""} session={s.id} />;
    if (r.kind === "mate") return <AgentCard key={r.item.key} name={r.item.from === "lead" ? "Lead" : r.item.from ?? ""} kind={r.item.kind ?? ""} text={r.item.text ?? ""} session={s.id} />;
    // One typed mid-turn is in the transcript once Claude takes it in, at its next step: by then it's sent, not queued.
    if (r.kind === "you" && commentedOf(r.item.text ?? "")) return <div key={r.item.key} {...sx("you", ms.you, stylex.defaultMarker())} data-at={r.item.key}><YourComment said={commentedOf(r.item.text ?? "")!} session={s.id} /></div>;
    if (r.kind === "you" && saidOf(r.item.text ?? "")) return <div key={r.item.key} {...sx("you", ms.you, stylex.defaultMarker())} data-at={r.item.key}><YourComments said={saidOf(r.item.text ?? "")!} session={s.id} /></div>;
    if (r.kind === "answers") return <ClaudeAnswers key={r.key} threads={r.threads} at={r.at} session={s.id} />;
    if (r.kind === "you") return <You key={r.item.key} at={r.item.key} {...saidTo(s, r.item.text ?? "")} thumbs={Array.from({ length: r.item.images ?? 0 }, (_, i) => `/api/live/${s.id}/image/${r.item.key}/${i}`)} files={r.item.files} when={r.item.at}
      onEdit={editable.has(r.item.key) ? (text) => s.edit(r.item.key, text) : undefined} />;
    if (r.kind === "text") return <Reply key={r.item.key} at={r.item.key} msg={r.item.msg} text={r.item.text ?? ""} when={r.item.at} session={s.id} shots={r.shots} />;
    if (r.kind === "shots") return <Shots key={r.key} shots={r.shots} />;
    if (r.kind === "thought") return <ThoughtRow key={r.item.key} text={r.item.text ?? ""} session={s.id} />;
    if (r.kind === "came") return <CameCard key={r.item.key} came={r.item.came!} at={r.item.at} />;
    if (r.kind === "sent") return <Sent key={r.key} at={r.key} page={page} section={r.section} latest={n === latest[r.section]} />;
    if (r.kind === "note") {
      if (r.item.root) return <RootLine key={r.item.key} run={r.item.root} />;
      const stepped = Boolean(r.item.id) && s.items.some((i) => i.t === "tool" && i.id === r.item.id && (i.name === "Agent" || i.name === "Task"));
      return stepped || r.item.report ? <AgentNote key={r.item.key} s={s} note={r.item} stepped={stepped} /> : <p key={r.item.key} {...stylex.props(ms.note)}>{r.item.text}</p>;
    }
    const current = tail && n === rows.length - 1;
    return <Steps key={r.key} s={s} items={r.items} running={current ? liveSteps : []} live={current} details={details} />;
  };
  // What is still coming goes on as the list's last rows: the list keeps a row's height by its place, so a reply that
  // lands as a row takes its streamed words' place at their height. Drawn under the list, it shrank to the list's guess
  // for a frame as it landed, and the chat jumped up by the difference (302px, 17 Nov).
  const coming = [
    ...s.pending.slice(0, starts).map(you),
    ...(liveSteps.length > 0 && !(tail && last?.kind === "steps") ? [<Steps key="live-steps" s={s} items={[]} running={liveSteps} live details={details} />] : []),
    ...liveText.map((b) => <Reply key={`${b.msg}:${b.index}`} msg={b.msg} text={b.text} streaming />),
    ...s.pending.slice(starts).map(you),
    ...(s.working && !liveText.length && !s.asks.some((a) => a.tool !== "sudo") ? [<Working key="working" since={s.since} status={s.status} />] : []),
  ];
  const drawn: (Row | ReactElement)[] = [...rows, ...coming];
  const top = useRef<{ key: string; list: number } | null>(null);
  let above = top.current ? rows.findIndex((r) => keyOf(r) === top.current!.key) : 0;
  if (rows.length && (!top.current || above < 0)) {
    top.current = { key: keyOf(rows.find((r) => "item" in r) ?? rows[0]), list: top.current ? top.current.list + 1 : 0 };
    above = rows.findIndex((r) => keyOf(r) === top.current!.key);
  }
  const first = FIRST - Math.max(0, above);
  const started = Boolean(view) && drawn.length > 0;
  const guesses = useMemo(() => drawn.map((d) => (isValidElement(d) ? 42 : guessOf(d, view?.clientWidth ?? 0))), [started]); // eslint-disable-line react-hooks/exhaustive-deps
  const [placed, setPlaced] = useState(false);
  useEffect(() => {
    if (!placed || !from) return;
    const idle = requestIdleCallback(() => setFrom(null), { timeout: 500 });
    return () => cancelIdleCallback(idle);
  }, [placed, from]);
  useSplash(s.loaded && drawn.length > 0 && !placed);
  useEffect(() => {
    if (placed || !view || !drawn.length) return;
    let was = "";
    let frame = requestAnimationFrame(function look() {
      const last = [...view.querySelectorAll<HTMLElement>(".convo-rows [data-index]")].at(-1), box = view.getBoundingClientRect(), at = last?.getBoundingClientRect();
      const now = `${view.scrollHeight} ${at?.bottom}`, still = now === was && Math.abs(box.bottom - below(view) - (at?.bottom ?? 0)) < 8;
      was = now;
      if (last && at!.top < box.bottom && (still || last.checkVisibility({ visibilityProperty: true }))) {
        last.parentElement!.style.visibility = "visible";
        setPlaced(true);
      } else frame = requestAnimationFrame(look);
    });
    return () => cancelAnimationFrame(frame);
  }, [placed, view, drawn.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  return view && drawn.length > 0 && (
    <Virtuoso key={top.current?.list ?? 0} ref={list} className="convo-rows" customScrollParent={view} data={drawn} firstItemIndex={first} heightEstimates={guesses} skipAnimationFrameInResizeObserver
      computeItemKey={(_, d) => (isValidElement(d) ? String(d.key) : keyOf(d))}
      initialTopMostItemIndex={{ index: "LAST", align: "end", offset: below(view) }}
      increaseViewportBy={800} itemContent={(n, d) => (isValidElement(d) ? d : row(d, n - first))} />
  );
});

function RootLine({ run }: { run: RootRun }) {
  const [whole, setWhole] = useState(false);
  return (
    <p {...stylex.props(ms.note, ms.root)} title={whole ? undefined : run.command} onClick={() => getSelection()?.isCollapsed && setWhole(!whole)}>
      <span {...stylex.props(whole ? ms.rootWhole : ms.rootCut)}>Ran as {run.user}: {run.command.replace(/^\/usr\/s?bin\//, "")}</span>
      {Boolean(run.exit) && <span {...stylex.props(ms.rootExit)}>exit {run.exit}</span>}
    </p>
  );
}

// The plan or the card a session sent, where it sent it: the latest drawn, its text folded under Details; an earlier one
// a line ("A", the user, 1 Nov, drawing the latest plan as the card is). No chat writes a card since 4 Nov: an older
// chat's stays where it was sent.
const Sent = observer(function Sent({ at, page, section, latest }: { at: string; page: IssuePageData | null; section: Section; latest: boolean }) {
  const parts = !page ? null : section === "Plan" ? page.plan_card : page.card ?? (page.result ? [page.result_html, ""] : null);
  const name = section === "Plan" ? "Plan" : "Card";
  if (!latest || !page || !parts) {
    return <p {...stylex.props(ms.sentHead, ms.sentLine)} data-at={at}>{cloneElement(GLYPH.file, sx("glyph", ms.sentGlyph))}<span {...stylex.props(ms.sentName)}>{name}</span><span {...stylex.props(ms.sentWhen)}>{latest ? "sent" : "an earlier version, sent"}</span></p>;
  }
  return (
    <div {...sx("sent", ms.sent)} data-at={at}>
      <div {...stylex.props(ms.sentHead, ms.sentTop)}>{cloneElement(GLYPH.file, sx("glyph", ms.sentGlyph))}<span {...stylex.props(ms.sentName)}>{name}</span></div>
      <div {...sx("reply body sent-body", rp.reply, rp.sent)} dangerouslySetInnerHTML={{ __html: parts[0] }} />
      {parts[1] && (
        <details {...stylex.props(ms.details)}>
          <summary {...stylex.props(ms.summary)}>Details</summary>
          <div {...sx("reply body", rp.reply, rp.sent)} dangerouslySetInnerHTML={{ __html: parts[1] }} />
        </details>
      )}
    </div>
  );
});

// The steps Approve runs, and Approve itself on the card's title line, stuck to the composer in the chat's foot while the
// issue waits on Approve: you untick a step there as on the issue's page, and Approve skips it. "the approve button goes
// to the card and the card sticks to the composer rather than having the working... under the card" (the user, 11 Nov).
// Where it shows, the head's and the Inbox bar's step leaves out its Approve (HeadStep).
const LandsCard = observer(function LandsCard({ data }: { data: IssuePageData }) {
  const { p, step, skip, setSkip, trust, act } = useStep(data);
  if (!landsShown(data) || !data.lands) return null;
  return (
    <div {...sx("land-card", fr.land)}>
      <Screens card slug={p.slug} screens={data.screens} />
      <Lands card lands={data.lands} skip={skip} setSkip={setSkip} action={<StepButtons p={p} step={step} trust={trust} act={act} xstyle={fr.landStep} />} />
    </div>
  );
});

// Whether the card holds the step: the issue waits on Approve and its session gave the steps to run.
const landsShown = (data: IssuePageData) => Boolean(data.reviewing && data.lands?.steps.length);

// The messages you can edit: yours since the last compaction, but not the chat's first, a command, or one typed while
// Claude worked, which it read in the middle of a turn (the server's transcript.ts, editPoint).
function editableIn(items: Item[]): Set<string> {
  const keys = new Set<string>();
  let answered = false;
  for (const i of items) {
    if (i.t === "note" && i.compact) keys.clear();
    else if (i.t === "text" || i.t === "tool") answered = true;
    else if (i.t === "you" && answered && !i.queued && !i.text?.startsWith("/")) keys.add(i.key);
  }
  return keys;
}

const LONG = 600; // characters past which a message shows its first lines only, as claude.ai shows a long paste

const saidTo = (s: LiveSession, text: string) => guideOf(s.meta?.agent)?.read(text) ?? { text };

const AboutList = ({ about, onDrop }: { about: About[]; onDrop?: (one: About) => void }) => about.length > 0 && (
  <span {...stylex.props(ms.abouts)}>
    {about.map((one) => <span key={one.id} title={one.label} {...stylex.props(ms.about)}><span {...stylex.props(ms.aboutText)}>{one.label}</span>{onDrop && <IconButton size="xs" label="Take it off" icon={GLYPH.close} onClick={() => onDrop(one)} />}</span>)}
  </span>
);

const NONE = createStore<About[]>([]);

function Chips({ s }: { s: LiveSession }) {
  const held = guideOf(s.meta?.agent)?.about ?? NONE, about = useStore(held);
  return <AboutList about={about} onDrop={(one) => held.set(about.filter((a) => a !== one))} />;
}

function You({ at, text, about = [], thumbs, files, when, queued, lost, onSend, onSendNow, onEdit }: { at?: string; text: string; about?: About[]; thumbs?: string[]; files?: string[]; when?: number;
  queued?: boolean; lost?: boolean; onSend?: () => void; onSendNow?: () => void; onEdit?: (text: string) => Promise<boolean> }) {
  const [all, setAll] = useState(false);
  const [big, setBig] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const long = text.length > LONG && !all;
  if (editing && onEdit) {
    return (
      <div {...sx("you", ms.you, stylex.defaultMarker())} data-at={at}>
        <EditMessage text={text} bare={!thumbs?.length && !files?.length} onSend={onEdit} onCancel={() => setEditing(false)} />
      </div>
    );
  }
  return (
    <div {...sx(join("you", (queued || lost) && "queued"), ms.you, stylex.defaultMarker())} data-at={at}>
      <div {...sx("you-bubble", ms.bubble, (queued || lost) && ms.bubbleQueued)}>
        {thumbs?.length ? (
          <span {...stylex.props(ms.thumbs, ms.photos)}>
            {thumbs.map((u) => <img key={u} src={u} alt="Attached image" loading="lazy" onClick={() => setBig(u)} {...stylex.props(ms.photo)} />)}
          </span>
        ) : null}
        <AboutList about={about} />
        {files?.length ? <span {...stylex.props(ms.files, (queued || lost) && ms.filesQueued)}>{files.join(" · ")}</span> : null}
        {long ? <span {...stylex.props(ms.folded)}>{inMessage(text)}</span> : inMessage(text)}
      </div>
      {big && createPortal(
        <div {...stylex.props(ms.lightbox)} role="dialog" onClick={() => setBig(null)} onKeyDown={(e) => e.key === "Escape" && setBig(null)} tabIndex={-1} ref={(el) => el?.focus()}>
          <img src={big} alt="Attached image" {...stylex.props(ms.big)} />
        </div>,
        document.body,
      )}
      {long && <QuietButton kind="more" onClick={() => setAll(true)}>Show all</QuietButton>}
      {text && <CopyMessage text={text} when={when} mine onEdit={onEdit && (() => setEditing(true))} />}
      {queued && (
        <span {...stylex.props(ms.queued)}>
          {cloneElement(GLYPH.clock, sx("glyph", ms.queuedGlyph))}Queued
          {onSendNow && <QuietButton kind="more" title="Send now  Ctrl Enter" onClick={onSendNow}>Send now</QuietButton>}
        </span>
      )}
      {lost && (
        <span {...stylex.props(ms.queued)}>
          {cloneElement(GLYPH.none, sx("glyph", ms.queuedGlyph))}Not sent
          <QuietButton kind="more" title="Send it again" onClick={onSend}>Send</QuietButton>
        </span>
      )}
    </div>
  );
}

// A message of yours opened in its place to be edited, as claude.ai's: Enter sends it, Esc leaves it as it was. Once
// sent, the chat drops it and all after it. bare: it has no image or file, so it needs words.
function EditMessage({ text, bare, onSend, onCancel }: { text: string; bare: boolean; onSend: (text: string) => Promise<boolean>; onCancel: () => void }) {
  const [draft, setDraft] = useState(text);
  const [sending, setSending] = useState(false);
  const can = !sending && (!bare || Boolean(draft.trim()));
  const send = async () => {
    if (!can) return;
    setSending(true);
    if (!(await onSend(draft))) setSending(false);
  };
  return (
    <div {...stylex.props(ms.edit)}>
      <textarea {...stylex.props(ms.editBox)} aria-label="Edit message" value={draft} autoFocus onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && enterSends(e)) {
            e.preventDefault();
            void send();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation(); // the frame's Esc would leave the box and keep it open
            onCancel();
          }
        }} />
      <div {...stylex.props(ms.editFoot)}>
        <span {...stylex.props(ms.editNote)}>Only the chat goes back. Files stay as they are.</span>
        <Button variant="ghost" size="sm" type="button" title="Cancel  Esc" onClick={onCancel} disabled={sending}>Cancel</Button>
        <Button variant="primary" size="sm" type="button" title="Send  Enter" onClick={() => void send()} disabled={!can}>{sending ? "Sending…" : "Send"}</Button>
      </div>
    </div>
  );
}

// A reply, marked with where it is (at), with its time (when) and Copy under it once it has all its words.
// msg is the reply's message id, by which its landed Reply carries on the streaming one's fade (pace.ts).
const Reply = function Reply({ at, msg, text: all, when, session, shots, streaming = false }: { at?: string; msg?: string; text: string; when?: number; session?: string; shots?: Shot[]; streaming?: boolean }) {
  const text = useEvenPace(all, streaming);
  // Its pictures once it has all its words, which the transcript then holds for the server to check (markdown.ts).
  const html = useMemo(() => markdown(text, streaming ? undefined : session), [text, streaming, session]);
  const el = useRef<HTMLDivElement>(null);
  useFadeIn(el, html, msg, streaming);
  const body = <div ref={el} {...sx(join("reply body", streaming && "streaming"), rp.reply, streaming ? rp.streaming : rp.said)} data-at={at} dangerouslySetInnerHTML={{ __html: html }} />;
  return streaming ? body : <div {...stylex.props(ms.said, stylex.defaultMarker())}>{body}{shots && <Shots shots={shots} />}<CopyMessage text={text} when={when} /></div>;
};

function Shots({ shots }: { shots: Shot[] }) {
  const [coming, setComing] = useState(shots.length);
  const came = () => setComing((n) => n - 1);
  return (
    <span {...sx("reply-shots", ms.thumbs, coming > 0 && ms.thumbsComing)}>
      {shots.map((p) => <img key={p.src} src={p.src} alt={p.name} onLoad={came} onError={came} {...stylex.props(ms.thumb)} />)}
    </span>
  );
}

// A message's Copy, as claude.ai's (measured 1 Nov): a quiet 24px icon under it that puts its text on the clipboard,
// a reply's as its Markdown, and shows a tick for 2 s. It shows while the mouse is on the message, in room kept for it,
// so nothing moves ("add a copy msg button under the msg similar to claude", the user, 1 Nov). The message's time shows
// beside it, at the message's outer edge, the whole date in its tooltip ("i want timestamp under each msg", 1 Nov).
function CopyMessage({ text, when, mine, onEdit }: { text: string; when?: number; mine?: boolean; onEdit?: () => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <div {...stylex.props(ms.actions, mine && ms.actionsMine, copied && ms.shown)}>
      {when ? <time {...stylex.props(ms.time, mine && ms.timeMine)} dateTime={new Date(when).toISOString()} title={whole(when)}>{sent(when)}</time> : null}
      {onEdit && <IconButton size="sm" type="button" label="Edit" onClick={onEdit} icon={GLYPH.pencil} />}
      <IconButton size="sm" type="button" label="Copy"
        onClick={() => void toClipboard(text).then(() => setCopied(true))} icon={copied ? GLYPH.check : GLYPH.copy} />
    </div>
  );
}

// Draws again each second while on, for a time that runs.
export function useTick(on = true) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [on]);
}

// How long since a moment: 12s, 3m 4s, 1h 5m.
export function elapsed(from: number): string {
  const secs = Math.max(0, Math.round((Date.now() - from) / 1000));
  return secs < 60 ? `${secs}s` : secs < 3600 ? `${Math.floor(secs / 60)}m ${secs % 60}s` : `${Math.floor(secs / 3600)}h ${Math.floor(secs / 60) % 60}m`;
}

// A moment as its time today, and with its weekday on another day: 18:40, Thu 04:00.
const moment = (ms: number) =>
  new Date(ms).toDateString() === new Date().toDateString() ? clock(ms) : `${weekday(ms)} ${clock(ms)}`;

// Each of the plan's limits, by rate_limit_info's rateLimitType.
const limits: Record<string, string> = {
  five_hour: "5-hour limit",
  seven_day: "Weekly limit",
  seven_day_opus: "Weekly Opus limit",
  seven_day_sonnet: "Weekly Sonnet limit",
  seven_day_overage_included: "Weekly limit",
  overage: "Extra usage limit",
};

// What holds the turn up, in the working line's words.
function held(status: Status): string {
  if (status.kind === "compacting") return "Compacting the conversation";
  if (status.kind === "limit") return `${limits[status.window ?? ""] ?? "Usage limit"} reached${status.resets ? ` · resets ${moment(status.resets * 1000)}` : ""}`; // resetsAt is in seconds
  const wait = Math.ceil((status.until - Date.now()) / 1000);
  return `${wait > 0 ? `Retrying in ${wait}s` : "Retrying"} · ${status.error.replace(/_/g, " ")} · attempt ${status.attempt} of ${status.of}`;
}

function Working({ since, status }: { since: number; status: Status | null }) {
  useTick();
  return (
    <p {...stylex.props(st.working)}>
      {!status ? <Shimmer>Working</Shimmer> : status.kind === "compacting" ? <Shimmer>{held(status)}</Shimmer> : held(status)}
      {!status && Date.now() - since >= 1000 && <span {...stylex.props(st.workingFor)}>{elapsed(since)}</span>}
      <span {...stylex.props(st.workingKey)}>Ctrl C to stop</span>
    </p>
  );
}

// What a fold of tool steps did, in a few words: "Read 3 files, ran 2 commands".
function summed(items: (Item | Block)[]): string {
  const count = new Map<string, number>();
  for (const i of items) {
    const name = "t" in i ? (i.t === "thinking" ? "Thinking" : i.name ?? "") : i.kind === "thinking" ? "Thinking" : i.name ?? "";
    const word = name === "Read" ? "read" : name === "Edit" || name === "Write" || name === "NotebookEdit" ? "edit"
      : name === "Bash" ? "ran" : name === "Grep" || name === "Glob" ? "search" : name === "WebSearch" || name === "WebFetch" ? "web"
      : name === "Agent" || name === "Task" ? "agent" : name === "Thinking" ? "think" : name === "Skill" ? "skill"
      : name === "AskUserQuestion" ? "ask" : "tool";
    count.set(word, (count.get(word) ?? 0) + 1);
  }
  const n = (k: string, one: string, many: string) => (count.get(k) ? [count.get(k) === 1 ? one : many.replace("#", String(count.get(k)))] : []);
  const parts = [
    ...n("think", "thought", "thought"), ...n("read", "read a file", "read # files"), ...n("search", "searched", "searched # times"),
    ...n("edit", "edited a file", "edited # files"), ...n("ran", "ran a command", "ran # commands"), ...n("web", "looked on the web", "looked on the web # times"),
    ...n("agent", "ran an agent", "ran # agents"), ...n("skill", "used a skill", "used # skills"), ...n("ask", "asked you", "asked you # times"),
    ...n("tool", "used a tool", "used # tools"),
  ];
  const text = parts.join(", ");
  return text ? text[0].toUpperCase() + text.slice(1) : "";
}

// Open from the start, one line per step, as Claude Code's terminal shows them (20 Oct: "just don't collapse by
// default"); each step's input and output stay a click away.
const Steps = observer(function Steps({ s, items, running, live: isLive, details }: { s: LiveSession; items: Item[]; running: Block[]; live: boolean; details: boolean }) {
  // details: Settings > Preferences > Show command details. Off, a fold starts shut, on its one line.
  const mine = guideOf(s.meta?.agent);
  const [opened, setOpened] = useState<boolean | null>(null); // what a click chose, which outlasts the setting
  const open = opened ?? details;
  const setOpen = (to: boolean) => setOpened(to);
  // A shut fold still shows its subagents and its edits, as Claude Code always shows an Agent block and a diff.
  const kept = items.filter((i) => i.t === "tool" && (i.name === "Agent" || i.name === "Task" || s.results.get(i.id!)?.patch));
  const want = opening.get(), asked = Boolean(want) && items.some((i) => i.id === want);
  useEffect(() => { if (asked) setOpened(true); }, [asked]);
  const failed = items.some((i) => i.t === "tool" && s.results.get(i.id!)?.error);
  const now = running[running.length - 1];
  const lastTool = [...items].reverse().find((i) => i.t === "tool");
  const pendingTool = isLive && lastTool && !s.results.has(lastTool.id!) ? lastTool : null;
  return (
    <div {...stylex.props(st.fold)}>
      <FoldHead open={open} onClick={() => setOpen(!open)}>
        <span>{summed([...items, ...running]) || "Working"}</span>
        {failed && <span {...stylex.props(st.failed)}>a step failed</span>}
      </FoldHead>
      {!open && isLive && (now || pendingTool) && (
        <p {...stylex.props(st.now)}>{now ? (now.kind === "thinking" ? "Thinking" : now.name ?? "Tool") : `${pendingTool!.name} ${pendingTool!.summary ?? ""}`}</p>
      )}
      {!open && kept.length > 0 && (
        <div {...stylex.props(st.list)}>
          <StepList s={s} items={kept} results={s.results} running={s.working} />
        </div>
      )}
      {open && (
        <div {...stylex.props(st.list)}>
          <StepList s={s} items={items} results={s.results} running={s.working} />
          {running.map((b) => <StepBusy key={`${b.msg}:${b.index}`}><StepName>{b.kind === "thinking" ? "Thinking" : b.name}</StepName></StepBusy>)}
        </div>
      )}
      {mine && items.map((i) => {
        const done = i.t === "tool" ? s.results.get(i.id!) : undefined;
        return done && !done.error ? <Fragment key={`${i.key}:made`}>{mine.outcome(i.name ?? "", done.text ?? "")}</Fragment> : null;
      })}
    </div>
  );
});

// A fold's steps in order, a line each, but for Claude's commands, which draw as a terminal shows them, one block for
// each run of them ("yep A", the user, 31 Oct, of two mockups), and its edits, which draw the lines they changed
// (EditDiff.tsx). Whether the turn or the subagent still runs, which a command with no output yet is running in.
function StepList({ s, items, results, running }: { s: LiveSession; items: Item[]; results: Map<string, Item>; running: boolean }) {
  const runs: (Item | Item[])[] = [];
  for (const i of items) {
    const last = runs[runs.length - 1];
    if (i.t === "tool" && i.name === "Bash") Array.isArray(last) ? last.push(i) : runs.push([i]);
    else runs.push(i);
  }
  return runs.map((r) => Array.isArray(r) ? (
    <div key={r[0].key} {...stylex.props(st.cmds)}>
      {r.map((i, n) => <Command key={i.key} s={s} item={i} result={results.get(i.id!)} running={running} next={n > 0} />)}
    </div>
  ) : r.t === "thinking" ? <Thought key={r.key} text={r.text ?? ""} />
    : results.get(r.id!)?.patch ? <EditDiff key={r.key} item={r} patch={results.get(r.id!)!.patch!} />
    : <Step key={r.key} s={s} item={r} result={results.get(r.id!)} />);
}

// A command as a terminal shows it: what Claude said it does, the command after its prompt, then what it printed, a long
// output only its last lines under how many came before, which a click opens whole ("but i'm afraid of long command
// results", the user, 31 Oct). Claude Code gives a command's output only once it ends, so one running shows its seconds.
function Command({ s, item, result, running, next }: { s: LiveSession; item: Item; result?: Item; running: boolean; next: boolean }) {
  const busy = !result && running;
  useTick(busy);
  const [open, setOpen] = useState(false);
  const [whole, setWhole] = useState<string | null>(null); // the output whole, of which the chat holds only the end (more)
  const command = item.command ?? item.summary ?? "";
  const what = item.summary !== cutTo(command, 120) ? item.summary : ""; // the summary is the command when Claude said nothing
  const out = (whole ?? result?.text ?? "").replace(/\x1b\[[0-9;]*m/g, "").replace(/\s+$/, "");
  const exit = result?.error ? /^Exit code \d+(\n|$)/.exec(out)?.[0] ?? out : ""; // a failure, as Claude Code says it
  const lines = out.length > exit.length ? out.slice(exit.length).split("\n") : [];
  const before = whole === null ? result?.more ?? 0 : 0; // the lines the chat does not hold
  const folds = before > 0 || lines.length >= LAST + FOLDS;
  const shown = folds && !open ? lines.slice(-LAST) : lines;
  const hidden = lines.length - shown.length + before;

  const toggle = async () => {
    if (!open && before && result) {
      const res = await fetch(`/api/live/${s.id}/result/${item.id}`);
      if (res.ok) setWhole(((await res.json()) as { text: string }).text);
      else toast(await reason(res));
    }
    setOpen(!open);
  };

  return (
    <div {...stylex.props(next && st.cmdNext)}>
      {what && <div {...stylex.props(st.dim)}># {what}</div>}
      <div {...stylex.props(st.cmdLine)}><span {...stylex.props(st.dim)}>$ </span>{command}</div>
      {exit && <div {...stylex.props(st.failed)}>{exit.trimEnd()}</div>}
      {folds && (
        <QuietButton kind="line" onClick={() => void toggle()}>
          {hidden ? `… ${hidden.toLocaleString()} more line${hidden === 1 ? "" : "s"}` : `… only the last ${LAST} lines`}
        </QuietButton>
      )}
      {shown.length > 0 && <div>{shown.join("\n")}</div>}
      {busy && <div {...stylex.props(st.dim)}>running{item.at ? ` · ${elapsed(item.at)}` : ""}</div>}
    </div>
  );
}

// A long output's lines the chat shows, its end, where a build says its error or its result; and the fewest a fold
// hides, since a fold over fewer costs as much room as the lines.
const LAST = 8, FOLDS = 4;

const cutTo = (text: string, n: number) => (text.length > n ? `${text.slice(0, n)}…` : text); // as the server cuts a summary

// A thought shows its first line, as a step does its summary, and the whole of it on a click.
function Thought({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <StepLine onClick={() => setOpen(!open)}>
        <StepName>Thought</StepName>
        <StepWhat>{text.trim().split("\n")[0]}</StepWhat>
      </StepLine>
      {open && <div {...stylex.props(st.thought)}>{text}</div>}
    </div>
  );
}

function ThoughtRow({ text, session }: { text: string; session: string }) {
  const html = useMemo(() => markdown(text.trim(), session), [text, session]);
  return <div {...sx("reply body thought-row", rp.reply)} dangerouslySetInnerHTML={{ __html: html }} />;
}

function Step({ s, item, result }: { s: LiveSession; item: Item; result?: Item }) {
  const [open, setOpen] = useState(false);
  if (item.name === "Agent" || item.name === "Task") return <AgentStep s={s} item={item} result={result} />;
  return (
    <StepState busy={!result} error={Boolean(result?.error)}>
      <div>
        <StepLine onClick={() => setOpen(!open)}>
          <StepName>{item.name}</StepName>
          <StepWhat>{item.summary}</StepWhat>
        </StepLine>
        {open && (
          <div>
            <pre {...stylex.props(st.detail)}>{item.input}</pre>
            {result && <pre {...stylex.props(st.detail)}>{result.text || "(no output)"}</pre>}
          </div>
        )}
      </div>
    </StepState>
  );
}

// The Agent call the Running popover last asked to open: its fold and its step open, and the chat brings it into view.
const opening = observable.box<string | null>(null);

// A subagent as Claude Code draws its Agent block: its latest few steps under it as it works, with how many came before,
// and every step and its reply once opened, a click on its line or on "more"; its prompt is a click away of its own.
const AgentStep = observer(function AgentStep({ s, item, result }: { s: LiveSession; item: Item; result?: Item }) {
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState(false);
  const asked = opening.get() === item.id;
  useEffect(() => { if (asked) setOpen(true); }, [asked]);
  const items = useAgentItems(s, item.id!);
  const task = s.tasks.find((t) => t.tool === item.id);
  const tools = (items ?? []).filter((i) => i.t === "tool");
  const results = new Map((items ?? []).filter((i) => i.t === "result").map((i) => [i.id!, i]));
  const peek = tools.slice(-PEEK);
  const before = tools.length - peek.length;
  const ended = Boolean(result) && !task;
  return (
    <StepState busy={!ended} error={Boolean(result?.error)}>
      <div className="step agent" data-tool={item.id}>
        <StepLine aria-expanded={open} onClick={() => setOpen(!open)}>
          <StepName>{task ? taskName(s, task) : agentName(item)}</StepName>
          <StepWhat>{item.summary}</StepWhat>
          {tools.length > 0 && <span {...stylex.props(st.agentCount)}>{tools.length} {tools.length === 1 ? "step" : "steps"}</span>}
        </StepLine>
        {open ? (
          <div>
            <QuietButton kind="step" onClick={() => setPrompt(!prompt)}>{prompt ? "Hide the prompt" : "Prompt"}</QuietButton>
            {prompt && <pre {...stylex.props(st.detail)}>{item.input}</pre>}
            <AgentSteps s={s} tool={item.id!} result={result} items={items} inDetail />
          </div>
        ) : peek.length > 0 && (
          <div {...stylex.props(st.peek)}>
            {before > 0 && <QuietButton kind="step" onClick={() => setOpen(true)}>+{before} more {before === 1 ? "step" : "steps"}</QuietButton>}
            {peek.map((i) => (
              <p key={i.key} {...stylex.props(st.peekRow)}>
                <StepName peek error={Boolean(results.get(i.id!)?.error)}>{i.name}</StepName><StepWhat>{i.summary}</StepWhat>
              </p>
            ))}
          </div>
        )}
      </div>
    </StepState>
  );
});

// How many of a subagent's latest steps its Agent step shows shut, as Claude Code shows three.
const PEEK = 3;

// The subagent's type from its Agent call's input, once it no longer runs.
function agentName(item: Item): string {
  try {
    const type = (JSON.parse(item.input ?? "{}") as { subagent_type?: string }).subagent_type;
    return type && type !== "general-purpose" ? type : "Agent";
  } catch {
    return "Agent";
  }
}

// A subagent's steps and words, from its transcript: read once its Agent step shows, and again at each step it takes
// while it runs (its task's count, host.ts).
function useAgentItems(s: LiveSession, tool: string, skip = false): Item[] | null {
  const task = s.tasks.find((t) => t.tool === tool);
  const [items, setItems] = useState<Item[] | null>(null);
  useEffect(() => {
    if (skip) return;
    let gone = false;
    void fetch(`/api/live/${s.id}/agent/${tool}`).then((r) => (r.ok ? r.json() : [])).then((list: Item[]) => { if (!gone) setItems(list); });
    return () => { gone = true; };
  }, [s.id, tool, task?.steps, Boolean(task), skip]);
  return items;
}

// A subagent's own steps, under its Agent step, ending with its reply. Its tool result stands in only when no steps
// were kept; a subagent in the background has none worth showing, only Claude Code's note to Claude that it started.
const AgentSteps = observer(function AgentSteps({ s, tool, result, items: given, inDetail }: { s: LiveSession; tool: string; result?: Item; items?: Item[] | null; inDetail?: boolean }) {
  const task = s.tasks.find((t) => t.tool === tool);
  const fetched = useAgentItems(s, tool, given !== undefined);
  const items = given === undefined ? fetched : given;
  if (!items) return null;
  const results = new Map(items.filter((i) => i.t === "result").map((i) => [i.id!, i]));
  const shown = items.filter((i) => i.t === "tool" || i.t === "thinking" || i.t === "text");
  if (!shown.length) {
    if (result && !result.text?.startsWith("Async agent launched")) return <pre {...stylex.props(inDetail ? st.detail : st.result)}>{result.text || "(no output)"}</pre>;
    return <p {...stylex.props(st.agentNone)}>{task ? "Starting…" : "No steps recorded."}</p>;
  }
  // Its words break its steps into runs, each drawn as a fold's are.
  const parts: (Item | Item[])[] = [];
  for (const i of shown) {
    const last = parts[parts.length - 1];
    if (i.t === "text") parts.push(i);
    else if (Array.isArray(last)) last.push(i);
    else parts.push([i]);
  }
  return (
    <div {...stylex.props(st.list)}>
      {parts.map((p) => (Array.isArray(p) ? <StepList key={p[0].key} s={s} items={p} results={results} running={Boolean(task)} />
        : <AgentText key={p.key} text={p.text ?? ""} session={s.id} />))}
    </div>
  );
});

// What a subagent says, its report above all, in Markdown as Claude's replies are, a size down.
function AgentText({ text, session }: { text: string; session: string }) {
  const html = useMemo(() => markdown(text, session), [text, session]);
  return <div {...sx("reply body agent-text", rp.reply, rp.agent)} dangerouslySetInnerHTML={{ __html: html }} />;
}

const AGENT_ENDED = /^(?:Background agent|Agent|Task) "([\s\S]*)" ([\s\S]+)$/;

function AgentNote({ s, note, stepped }: { s: LiveSession; note: Item; stepped: boolean }) {
  const [open, setOpen] = useState(false);
  const [, name = note.text ?? "", end = ""] = AGENT_ENDED.exec(note.text ?? "") ?? [];
  return (
    <AgentCard name={name} kind={end} text={open ? "" : note.report ?? ""} session={s.id}
      action={stepped && <Button variant="ghost" size="sm" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide steps" : "Steps"}</Button>}>
      {open && <AgentSteps s={s} tool={note.id!} />}
    </AgentCard>
  );
}

function AgentCard({ name, kind, text, session, action, children }: { name: string; kind: string; text: string; session: string; action?: ReactNode; children?: ReactNode }) {
  const html = useMemo(() => markdown(text, session), [text, session]);
  return (
    <FromCard icon={<RailIcon which="chats" className={cls(st.agentIcon)} />} name={name} kind={kind} action={action}>
      {text && <Folded html={html} hook="reply body agent-text" xstyle={[rp.reply, rp.agent, rp.card]} />}
      {children}
    </FromCard>
  );
}

// --- what runs beside the conversation ---------------------------------------------------------------------------------

// Each subagent, background command and watch running now, in the strip's Running popover, with its latest step and how
// long it has run. Only to look at: "i won't try to micromanage each shell or subagents" (the user, 19 Oct).
export const RunningList = observer(function RunningList({ s, picked }: { s: LiveSession; picked: () => void }) {
  useTick();
  return (
    <div aria-label="Running now">
      {s.tasks.map((t) => {
        const body = (<>
          <span {...stylex.props(st.runIcon)} aria-hidden="true">{small(KINDS[runs(s, t)])}</span>
          <span {...stylex.props(st.runName)}>{taskName(s, t)}</span>
          <span {...stylex.props(st.runWhat)}>{t.description}</span>
          {t.doing && <span {...stylex.props(st.runDoing)}>{t.doing}</span>}
          <span {...stylex.props(st.runTime)}>{t.steps ? <span>{t.steps} {t.steps === 1 ? "step" : "steps"}</span> : null}<span>{elapsed(t.since)}</span></span>
        </>);
        return t.kind === "local_agent" && t.tool
          ? <RunRow key={t.id} title="Show its steps" onMouseDown={(e) => e.preventDefault()}
              onClick={() => { picked(); showAgent(s, t.tool!); }}>{body}</RunRow>
          : <RunRow key={t.id}>{body}</RunRow>;
      })}
    </div>
  );
});

// A subagent's Agent step, opened with its fold and brought into view, from its row in the Running popover: "currently
// in desk i can't view what subagent does similar to claude code" (the user, 17 Nov), which lifts that list's "only to
// look at" of 19 Oct for subagents.
function showAgent(s: LiveSession, tool: string) {
  const view = document.querySelector<HTMLElement>(".dock .dock-scroll, .harness .dock-scroll");
  if (!view) return;
  runInAction(() => opening.set(tool));
  const row = rowsOf(s.items, s.results, null, s.id).find((r): r is Extract<Row, { kind: "steps" }> => r.kind === "steps" && r.items.some((i) => i.id === tool));
  reveal(view, row?.key ?? "", () => view.querySelector<HTMLElement>(`.step.agent[data-tool="${CSS.escape(tool)}"]`), (el) => {
    el.scrollIntoView({ block: "start", behavior: "instant" });
    el.classList.remove("brought");
    void el.offsetWidth;
    el.classList.add("brought");
    runInAction(() => opening.set(null)); // so a second click opens it again
  });
}

// A task by what it is: a subagent by its type, a watch by the Monitor call that started it, which Claude Code runs as a
// background command too (tried 19 Oct).
function taskName(s: LiveSession, t: Task): string {
  if (t.kind === "local_agent") return t.agent && t.agent !== "general-purpose" ? t.agent : "Agent";
  if (s.items.some((i) => i.id === t.tool && i.name === "Monitor")) return "Watch";
  return t.kind === "local_bash" ? "Shell" : t.kind.includes("workflow") ? "Workflow" : "Task";
}

const KINDS = { agent: GLYPH.agent, shell: GLYPH.shell, watch: GLYPH.watch, workflow: GLYPH.workflow, task: GLYPH.clock };
type Kind = keyof typeof KINDS;

function runs(s: LiveSession, t: Task): Kind {
  if (t.kind === "local_agent") return "agent";
  return taskName(s, t).toLowerCase() as Kind;
}

export function kindsOf(s: LiveSession): { kind: Kind; icon: ReactNode; count: number }[] {
  const kinds = new Map<Kind, number>();
  for (const t of s.tasks) kinds.set(runs(s, t), (kinds.get(runs(s, t)) ?? 0) + 1);
  return [...kinds].map(([kind, count]) => ({ kind, icon: small(KINDS[kind]), count }));
}

export function counted(s: LiveSession): string {
  const kinds = new Map<string, number>();
  for (const t of s.tasks) {
    const name = taskName(s, t).toLowerCase();
    kinds.set(name, (kinds.get(name) ?? 0) + 1);
  }
  return [...kinds].map(([name, n]) => `${n} ${n === 1 ? name : /(s|sh|ch|x)$/.test(name) ? `${name}es` : `${name}s`}`).join(", ");
}

// --- what waits on the user: a permission, or Claude's questions --------------------------------------------------------

interface Question {
  question: string;
  header?: string;
  options: { label: string; description?: string }[];
  multiSelect?: boolean;
}

const AskCard = observer(function AskCard({ s, ask }: { s: LiveSession; ask: Ask }) {
  if (ask.tool === "AskUserQuestion") return <Questions s={s} ask={ask} />;
  if (ask.tool === "sudo") return <SudoBlock s={s} ask={ask} />;
  const input = JSON.stringify(ask.input, null, 1);
  return (
    <div {...stylex.props(ak.card)}>
      <p {...stylex.props(ak.what)}>Claude wants to use <strong>{ask.tool}</strong></p>
      <pre {...stylex.props(ak.input)}>{input.length > 1200 ? `${input.slice(0, 1200)}…` : input}</pre>
      <div {...stylex.props(ak.buttons)}>
        <Button variant="ghost" type="button" onClick={() => s.answer(ask.id, { behavior: "deny", message: "The user said no in desk's panel." })}>Deny</Button>
        <Button variant="primary" type="button" onClick={() => s.answer(ask.id, { behavior: "allow", updatedInput: ask.input })}>Allow</Button>
      </div>
    </div>
  );
});

const Questions = observer(function Questions({ s, ask }: { s: LiveSession; ask: Ask }) {
  const questions = (ask.input.questions as Question[] | undefined) ?? [];
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const answers = () => Object.fromEntries(questions.map((q) => [q.question, [...(picked[q.question] ?? []), ...(other[q.question]?.trim() ? [other[q.question].trim()] : [])].join(", ")]));
  const submit = (a = answers()) => s.answer(ask.id, { behavior: "allow", updatedInput: { ...ask.input, answers: a } });
  const done = questions.every((q) => (picked[q.question]?.length ?? 0) > 0 || other[q.question]?.trim());
  const pick = (q: Question, label: string) => {
    const now = picked[q.question] ?? [];
    const next = q.multiSelect ? (now.includes(label) ? now.filter((x) => x !== label) : [...now, label]) : [label];
    setPicked({ ...picked, [q.question]: next });
    // One question with one answer: picking it is the answer, as in Claude Code's terminal.
    if (questions.length === 1 && !q.multiSelect) submit({ [q.question]: label });
  };
  return (
    <div {...stylex.props(ak.card)}>
      {questions.map((q, n) => (
        <div key={q.question} {...stylex.props(n > 0 && ak.next)}>
          {q.header && <span {...stylex.props(ak.header)}>{q.header}</span>}
          <p {...stylex.props(ak.what)}>{q.question}</p>
          <div {...stylex.props(ak.options)}>
            {q.options.map((o) => (
              <AskOption key={o.label} on={Boolean(picked[q.question]?.includes(o.label))} label={o.label} description={o.description} onClick={() => pick(q, o.label)} />
            ))}
            <AskOther placeholder="Something else…" value={other[q.question] ?? ""}
              onChange={(e) => setOther({ ...other, [q.question]: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter" && done) submit(); }} />
          </div>
        </div>
      ))}
      {(questions.length > 1 || questions.some((q) => q.multiSelect) || Object.values(other).some((v) => v.trim())) && (
        <div {...stylex.props(ak.buttons)}><Button variant="primary" type="button" disabled={!done} onClick={() => submit()}>Answer</Button></div>
      )}
    </div>
  );
});

// --- the composer ----------------------------------------------------------------------------------------------------

interface Pick { label: string; hint?: string; insert: string; found?: string; group?: string; issue?: { id: string; state: State } }

const valuesIn = (hint = "") => /^[[<]?\s*([\w.-]+(?:\s*\|\s*[\w.-]+)+)/.exec(hint)?.[1].split("|").map((v) => v.trim()) ?? [];

async function valuePicks(command: string, hint?: string): Promise<Pick[]> {
  if (command === "model") return (await loadModels().catch(() => [])).map((m) => ({ label: m.value, hint: m.name, insert: `${m.value} ` }));
  if (command === "effort") return EFFORTS.map(([value, label]) => ({ label: value, hint: label, insert: `${value} ` }));
  return valuesIn(hint).map((v) => ({ label: v, insert: `${v} ` }));
}

// The user's agents (GET /api/agents), asked once a page: @ at the start of a new desk chat offers them.
let agentList: Promise<Pick[]> | null = null;
const agentPicks = () => (agentList ??= fetch("/api/agents").then((r) => r.json())
  .then((list: { name: string; description: string }[]) => list.map((a) => ({ label: `@${a.name}`, hint: a.description, insert: `@${a.name} ` })))
  .catch(() => (agentList = null, [])));

const PATH_WORD = /^(~|\.\.?)?\//;

function issuePicks(typed: string): Pick[] {
  const phrase = fold(typed).trim(), words = phrase.split(/\s+/).filter(Boolean);
  if (!words.length || typed.includes("/")) return [];
  const num = new RegExp(`^(?:${KEY.toLowerCase()}-?)?(\\d+)$`).exec(phrase)?.[1];
  const found: { pick: Pick; rank: number; created: string }[] = [];
  for (const i of issues.bySlug.values()) {
    if (!i.num) continue;
    const id = `${KEY}-${i.num}`, title = fold(i.title), n = String(i.num);
    const rank = n === num ? 0 : num && n.startsWith(num) ? 1 : title.includes(phrase) ? 2 : 3;
    if (rank === 3 && !words.every((w) => `${fold(id)} ${title}`.includes(w))) continue;
    found.push({
      pick: { label: i.title, insert: `${id} `, group: "Issues", issue: { id, state: i.state } },
      rank: rank + (CLOSED.includes(i.state) ? 4 : 0), created: i.created,
    });
  }
  return found.sort((a, b) => a.rank - b.rank || b.created.localeCompare(a.created)).slice(0, 6).map((f) => f.pick);
}

async function filePicks(session: string, word: string, quoted?: boolean): Promise<{ list: Pick[]; at: number }> {
  const ask = async (route: string): Promise<string[]> => (await fetch(`/api/live/${session}/${route}?q=${encodeURIComponent(word)}`)).json();
  const paths = PATH_WORD.test(word) ? await ask("entries") : [];
  if (paths.length) return {
    at: 0,
    list: paths.map((p) => {
      const open = p.includes(" ") ? '"' : "";
      return { label: p, insert: p.endsWith("/") ? `@${open}${p}` : `@${open}${p}${open} ` };
    }),
  };
  return {
    at: -1,
    list: (await ask("files")).map((p) => {
      const mark = quoted || p.includes(" ") ? '"' : "";
      return { label: p, found: p, insert: `@${mark}${p}${mark} ` };
    }),
  };
}

const commonStart = (words: string[]) => words.reduce((all, word) => {
  let n = 0;
  while (n < all.length && all[n] === word[n]) n++;
  return all.slice(0, n);
});

// A word being typed that the composer completes: a / at the start, or after a space once a letter follows it, as
// Claude Code's terminal does; or an @ after a space.
function tokenAt(text: string, caret: number): { kind: "/" | "@" | "value" | "issue"; start: number; word: string; command?: string; quoted?: boolean } | null {
  const before = text.slice(0, caret);
  const ends = !/^\S/.test(text.slice(caret));
  const quoted = /(^|\s)@"([^"\n]*)$/.exec(before);
  if (quoted) return ends ? { kind: "@", start: before.length - quoted[2].length - 2, word: quoted[2], quoted: true } : null;
  const value = /(^|\s)\/([\w:.-]+)\s+([\w.-]*)$/.exec(before);
  if (value) return { kind: "value", start: before.length - value[3].length, word: value[3], command: value[2] };
  const slash = /^\/([\w:.-]*)$/.exec(before) ?? /\s\/([\w:.-]+)$/.exec(before);
  if (slash) return { kind: "/", start: before.length - slash[1].length - 1, word: slash[1] };
  const at = /(^|\s)@(?!")([^\s]*)$/.exec(before);
  if (at && ends) return { kind: "@", start: before.length - at[2].length - 1, word: at[2] };
  const words = /(^|\s)@([^\s@"][^@\n]*)$/.exec(before);
  if (words && ends) return { kind: "issue", start: before.length - words[2].length - 1, word: words[2] };
  return null;
}

// The images Claude takes inline, as claude.ai's composer sends them; any other file goes by its path (live.ts, Attachment).
const INLINE = /^image\/(png|jpeg|gif|webp)$/;

// What one message may carry, short of the server's 32 MB for a request once base64 has made it a third bigger.
const MAX_ATTACHED = 22 * 1024 * 1024;

// Claude Code shrinks every image before it sends it, to 2000 px a side and about 500 KB; a 4K screenshot sent as it
// is runs to several MB, which base64 then makes a third bigger. desk does the same here, in the browser, so that the
// upload is small too. GIFs stay as they are, as a canvas would keep only their first frame.
const IMAGE_SIDE = 2000;
const IMAGE_BYTES = 500 * 1024;

const dataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

// The image scaled to IMAGE_SIDE and, when it is still over IMAGE_BYTES, as a JPEG at falling quality; the file itself
// when it is small enough already or cannot be decoded.
async function shrink(file: File): Promise<Blob> {
  if (file.type === "image/gif") return file;
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { return file; }
  const scale = Math.min(1, IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= IMAGE_BYTES) return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const to = (type: string, quality?: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  let out = file.type === "image/png" ? await to("image/png") : null; // a PNG stays one when the scaling is enough
  if (out && out.size <= IMAGE_BYTES) return out;
  for (const quality of [0.85, 0.7, 0.55, 0.4]) {
    out = await to("image/jpeg", quality);
    if (out && out.size <= IMAGE_BYTES) break;
  }
  return out && out.size < file.size ? out : file;
}

async function readFile(file: File): Promise<Attachment> {
  const type = file.type || "application/octet-stream";
  const blob = INLINE.test(type) ? await shrink(file) : file;
  const url = await dataUrl(blob);
  return { name: file.name || "file", media_type: blob.type || type, data: url.slice(url.indexOf(",") + 1), size: blob.size, ...(INLINE.test(type) ? { url } : {}) };
}

// A file in the composer's box. It shows the moment it is pasted or dropped, an image from the file itself, while
// readFile shrinks and encodes it, which took 100 to 360 ms for a 3699x1792 screenshot (11 Nov) and longer for bigger
// files; `ready` is there until then, and gives the attachment, or null when the file could not be read. It is
// observable so that it fills in wherever it is by then, in the box or in the stash.
export type Attached = Attachment & { ready?: Promise<Attachment | null> };

function attaching(file: File): Attached {
  const type = file.type || "application/octet-stream";
  const preview = INLINE.test(type) ? URL.createObjectURL(file) : undefined;
  const a = observable<Attached>({ name: file.name || "file", media_type: type, data: "", size: file.size, url: preview, ready: undefined });
  const ready = readFile(file).then(
    (read) => (runInAction(() => Object.assign(a, read, { ready: undefined })), read),
    () => (toast(`Couldn't read ${a.name}.`), null),
  ).finally(() => preview && URL.revokeObjectURL(preview));
  runInAction(() => (a.ready = ready));
  return a;
}

// The box's files as they go: each still being read is waited for, and one that could not be read is left out.
const settle = async (list: Attached[]) => (await Promise.all(list.map((a) => a.ready ?? (({ ready: _, ...done }) => done)(a))))
  .filter((a): a is Attachment => a !== null);

const megabytes = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

// A file's kind under its name, as claude.ai's cards show it: its extension, or FILE.
const kindOf = (name: string) => /\.([^.]{1,8})$/.exec(name)?.[1].toUpperCase() ?? "FILE";

// /model and /effort at the start of a message, as many as typed and in any order (`/model opus /effort med`), set as
// the chip sets them, by a word that starts a model's or an effort's name; what follows them goes as the message.
// Claude Code would take only the first, with the rest as its argument.
const RUNS_CMD = /^\/(model|effort)\s+(\S+)(?:\s+|$)/;

async function runsIn(text: string): Promise<{ set: { model?: string; effort?: string }; shown: Partial<RunsShown>; rest: string } | null> {
  const set: { model?: string; effort?: string } = {}, shown: Partial<RunsShown> = {}, unknown: string[] = [];
  let rest = text, m: RegExpExecArray | null;
  while ((m = RUNS_CMD.exec(rest))) {
    const [, command, word] = m, w = word.toLowerCase(), bare = (name: string) => name.toLowerCase().replace(/\s+/g, "");
    rest = rest.slice(m[0].length);
    if (command === "effort") {
      const effort = EFFORTS.find(([value, label]) => value.startsWith(w) || bare(label).startsWith(w));
      if (effort) set.effort = shown.effort = effort[0];
      else unknown.push(`/effort ${word}`);
    } else {
      const model = (await loadModels().catch(() => [])).find((x) => x.value.toLowerCase().startsWith(w) || bare(x.name).startsWith(w));
      if (!model) unknown.push(`/model ${word}`);
      else {
        set.model = model.value;
        shown.name = model.name;
        if (!model.efforts.length) shown.effort = "";
      }
    }
  }
  if (rest === text) return null;
  if (unknown.length) throw new Error(`desk can't set ${unknown.join(" or ")}: a model is one the chip lists, an effort low, medium, high, xhigh or max.`);
  return { set, shown, rest: rest.trim() };
}

// What is typed and not yet sent, by chat (localStorage.composerDrafts), so a closed or reloaded tab gives it back,
// as claude.ai's composer does. Its files are in IndexedDB (sync/kept.ts). The 50 chats typed in
// last keep theirs. What Ctrl S put away is kept the same way (localStorage.composerStashes).
type Kept = "composerDrafts" | "composerStashes";

const kept = (store: Kept): Record<string, string> => JSON.parse(localStorage[store] ?? "{}");
const drafts = () => kept("composerDrafts");

function keep(store: Kept, id: string, text: string) {
  const { [id]: _, ...rest } = kept(store);
  const all = Object.entries(rest);
  if (text.trim()) all.push([id, text]);
  localStorage[store] = JSON.stringify(Object.fromEntries(all.slice(-50)));
}

const keepDraft = (id: string, text: string) => keep("composerDrafts", id, text);

const keeping = new Map<string, Promise<Attached[]>>();

function keepFiles(id: string, files: Promise<Attached[]>) {
  keeping.set(id, files);
  void files.then(settle).then(async (list) => {
    if (keeping.get(id) !== files) return;
    await (list.length ? keepOnDevice<DraftFiles>("drafts", { key: id, at: Date.now(), files: list }) : forgetOnDevice("drafts", id));
    if (keeping.get(id) === files) keeping.delete(id);
  });
}

interface DraftFiles extends OnDevice { files: Attachment[] }

const filesOf = (id: string): Promise<Attached[]> => keeping.get(id) ?? keptOnDevice<DraftFiles>("drafts", id).then((had) => had?.files ?? []);

function carryUnsent(to: string) {
  const from: string | undefined = localStorage.unsentChat;
  localStorage.unsentChat = to;
  if (!from) return;
  for (const store of ["composerDrafts", "composerStashes"] as const) {
    keep(store, to, kept(store)[from] ?? "");
    keep(store, from, "");
  }
  const files = filesOf(from);
  keepFiles(to, files);
  keepFiles(from, files.then(() => []));
}

// What Ctrl S put away, one per chat, as Claude Code's stash: the text, its files while the page lasts, and where the
// cursor was.
interface Stash { text: string; attached: Attached[]; caret: number }

const Composer = observer(function Composer({ s, mates, steps, live, inInbox, begins }: { s: LiveSession; mates: Teammates | null; steps: PlanStep[]; live: boolean; inInbox?: boolean; begins?: boolean }) {
  const [part, setPart] = useState<Part | null>(null);
  const [text, setText] = useState(() => drafts()[s.id] ?? "");
  useEffect(() => keepDraft(s.id, text), [s.id, text]);
  const [attached, setAttached] = useState<Attached[]>([]);
  const untouched = useRef(attached);
  useEffect(() => {
    let here = true;
    void filesOf(s.id).then((files) => {
      if (!here || !files.length) return;
      setAttached((now) => [...files, ...now]);
      leaveUnread(files);
    });
    return () => { here = false; };
  }, [s.id]);
  useEffect(() => { if (attached !== untouched.current) keepFiles(s.id, Promise.resolve(attached)); }, [s.id, attached]);
  const begun = s.items.length > 0;
  useEffect(() => { if (begun && localStorage.unsentChat === s.id) delete localStorage.unsentChat; }, [s.id, begun]);
  const [stash, setStash] = useState<Stash | null>(() => {
    const t = kept("composerStashes")[s.id];
    return t ? { text: t, attached: [], caret: t.length } : null;
  });
  useEffect(() => keep("composerStashes", s.id, stash?.text ?? ""), [s.id, stash]);
  const settings = usePage<{ stash_back_on_send: boolean; voice_auto_send: boolean }>("/api/settings").data;
  const stashBack = settings?.stash_back_on_send ?? true;
  const attachedNow = useRef(attached); // the box's files as they stand, for a send that fails after the stash came back
  attachedNow.current = attached;
  const textNow = useRef(text); // and its text
  textNow.current = text;
  const picker = useRef<HTMLInputElement>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [at, setAt] = useState(0);
  const [token, setToken] = useState<ReturnType<typeof tokenAt>>(null);
  const box = useRef<ComposerBox>(null);
  const autoSend = useRef(true);
  autoSend.current = settings?.voice_auto_send ?? true;
  const sendNewest = useRef(() => {});
  const ear = useMemo<Ear>(() => ({
    append: (words) => box.current?.append(words),
    text: () => box.current?.text() ?? "",
    send: () => sendNewest.current(),
    clear: () => { setText(""); setAttached([]); },
    put: setText,
    auto: () => autoSend.current,
  }), []);
  useEffect(() => { if (voice.session === s) voice.changed(box.current?.text() ?? ""); }, [text]);
  const touched = () => { if (voice.session === s) voice.touch(); };
  const heard = voice.session === s ? voice.heard : "", empty = !text.trim() && !attached.length && !heard;
  const unkept = attached.some((a) => a.ready) || Boolean(stash?.attached.length) || voice.listening || voice.session === s;
  useEffect(() => (unkept ? hold() : undefined), [unkept]);
  const commands = useRef<Promise<Pick[]> | null>(null);
  const hints = useRef(new Map<string, string | undefined>());
  const [known, setKnown] = useState<Set<string> | null>(null); // the names / takes, once asked
  const asked = useRef(0);
  useEffect(() => { if (picks.length) setPart(null); }, [picks.length]);
  // Messages waiting for Claude's next step, or not sent, which ↑ takes back.
  const queued = s.pending.some((p) => (s.working && p.mid) || p.lost);

  const commandList = () => (commands.current ??= fetch(`/api/live/${s.id}/commands`).then((r) => r.json())
    .then((list: { name: string; description: string; argumentHint?: string }[]) => {
      setKnown(new Set(list.map((c) => c.name)));
      hints.current = new Map(list.map((c) => [c.name, c.argumentHint]));
      return list.map((c) => ({ label: `/${c.name}`, hint: c.description, insert: `/${c.name} ` }));
    })
    .catch(() => (commands.current = null, [])));

  // A new chat started again in the folder picked for it: its / names are that folder's.
  useEffect(() => {
    commands.current = null;
    setKnown(null);
  }, [s.meta?.cwd]);

  // A turn starting means the host holds the session, which lists Claude Code's own commands too: the next / asks again.
  useEffect(() => {
    if (s.working) commands.current = null;
  }, [s.working]);

  // A / in the text, typed or kept in a draft, asks for the names it may mark.
  useEffect(() => {
    if (!known && /(^|\s)\/\w/.test(text)) void commandList();
  }, [text, known]);

  async function complete(t: ReturnType<typeof tokenAt>) {
    setToken(t);
    const n = ++asked.current;
    if (!t) return setPicks([]);
    let list: Pick[], first: number | undefined;
    if (t.kind === "value") {
      await commandList();
      const w = t.word.toLowerCase(), all = hints.current.has(t.command!) ? await valuePicks(t.command!, hints.current.get(t.command!)) : [];
      const rank = (p: Pick) => { const label = p.label.toLowerCase(); return label === w ? 0 : label.startsWith(w) ? 1 : 2; };
      list = all.filter((p) => p.label.toLowerCase().includes(w)).sort((a, b) => rank(a) - rank(b));
    } else if (t.kind === "/") {
      const w = t.word.toLowerCase();
      list = (await commandList()).filter((c) => c.label.slice(1).toLowerCase().includes(w))
        .sort((a, b) => Number(!a.label.slice(1).toLowerCase().startsWith(w)) - Number(!b.label.slice(1).toLowerCase().startsWith(w))).slice(0, 12);
    } else if (t.kind === "issue") {
      list = issuePicks(t.word);
      first = 0;
    } else {
      // A new desk chat's first @ names one of the user's agents, whom the chat is then with. A
      // chat still connecting, as right after New session, offers them too: desk switches only a new desk chat.
      const opening = (!s.meta || (s.meta.chat && !s.meta.agent)) && t.start === 0 && !s.items.length && !s.pending.length;
      const agents = opening ? (await agentPicks()).filter((a) => a.label.slice(1).toLowerCase().includes(t.word.toLowerCase())) : [];
      if (agents.length) list = agents;
      else {
        const found = t.quoted || PATH_WORD.test(t.word) ? [] : issuePicks(t.word), files = await filePicks(s.id, t.word, t.quoted);
        list = [...found, ...files.list.map((p) => (found.length ? { ...p, group: "Files" } : p))];
        first = found.length ? 0 : files.at;
      }
    }
    if (n !== asked.current) return; // a later keystroke asked again
    setPicks(list);
    // A / mid-message runs only if Claude takes it up, so, as in Claude Code, no row is picked: Enter still sends.
    setAt(first ?? (t.kind === "/" && t.start > 0 ? -1 : 0));
  }

  function close() {
    asked.current++;
    setPicks([]);
  }

  function extend() {
    if (!token || picks[0]?.found === undefined) return false;
    const common = commonStart(picks.map((p) => p.found!));
    const spaced = common.includes(" ");
    if (common.length <= token.word.length || (spaced && picks.length === 1)) return false;
    choose({ label: common, insert: `@${token.quoted || spaced ? '"' : ""}${common}` });
    return true;
  }

  function choose(p: Pick) {
    if (!token) return;
    const caret = box.current!.caret();
    const next = text.slice(0, token.start) + p.insert + text.slice(caret);
    setText(next);
    setPicks([]);
    setToken(null);
    requestAnimationFrame(() => box.current?.setCaret(token.start + p.insert.length));
    void complete(tokenAt(next, token.start + p.insert.length));
  }

  async function setRuns(typed: string): Promise<string | null> {
    try {
      const runs = await runsIn(typed);
      if (!runs) return typed;
      if (!(await s.pick(runs.set, runs.shown))) return null;
      const now = s.meta?.runs; // the pick's, drawn at once
      if (now) toast(`Now on ${now.effort ? `${now.name} · ${effortName(now.effort)}` : now.name}`);
      return runs.rest;
    } catch (error) {
      toast((error as Error).message);
      return null;
    }
  }

  function entered() {
    if (voice.session !== s) return text.trim();
    flushSync(() => {
      voice.finish();
      box.current?.flush();
    });
    return box.current?.text().trim() ?? "";
  }

  async function send() {
    if (empty) return;
    const typed = entered();
    const giveBack = nextBox(typed), sending = await settle(attached); // the box empties at once; a file still read is waited for
    const putBack = () => giveBack(typed, sending); // what failed to go
    if (!typed && !sending.length) return;
    const rest = await setRuns(typed);
    if (rest === null) return putBack();
    if (!rest && !sending.length) return;
    const mine = guideOf(s.meta?.agent), chips = mine?.about.get() ?? [];
    mine?.about.set([]);
    if (await s.send(mine ? mine.word(rest, chips) : rest, sending)) return;
    putBack();
    mine?.about.set(chips);
  }

  sendNewest.current = () => void send();

  // Ctrl+Enter while Claude works, Claude Code's send now: what is typed and what is queued go in at once.
  async function sendNow() {
    if (empty && !queued) return; // nothing goes, so the stash stays put
    const t = entered(), waiting = attached;
    const putBack = nextBox(t);
    const sending = await settle(waiting), rest = await setRuns(t);
    if (rest === null) return putBack(t, sending);
    const mine = guideOf(s.meta?.agent), chips = mine?.about.get() ?? [];
    mine?.about.set([]);
    const left = await s.sendNow(mine && rest ? mine.word(rest, chips) : rest, sending);
    if (left) putBack(left.text, left.attached);
  }

  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current!;
    const go = (e: Event) => {
      if (!s.working || (empty && !queued)) return;
      e.preventDefault();
      void sendNow();
    };
    el.addEventListener("send-now", go);
    return () => el.removeEventListener("send-now", go);
  });

  // Ctrl S, Claude Code's stash: what is typed goes away and the box empties, to write something else first. Ctrl S on
  // an empty box brings it back, and so does the next message entered, unless Settings says to wait for Ctrl S; Ctrl S
  // over both swaps them, so neither is lost.
  function swapStash() {
    const now = text.trim() || attached.length ? { text, attached, caret: box.current!.caret() } : null;
    if (!now && !stash) return toast(stashBack ? "Ctrl S puts away what is typed, until the next message is sent." : "Ctrl S puts away what is typed, until Ctrl S again.");
    setStash(now);
    restore(stash ?? { text: "", attached: [], caret: 0 });
  }

  // A message entered leaves the box: the stash comes back into it at once, as Claude Code's does as the message is
  // submitted, not once desk has it, unless Settings says to wait for Ctrl S, or the message is a slash command, which
  // Claude Code's skips. Otherwise the box empties. Gives back what puts a message that failed to go back in the box:
  // a stash that came back goes away again, as the box holds it then.
  function nextBox(typed: string) {
    const back = stashBack && !typed.startsWith("/") ? stash : null;
    if (back) {
      setStash(null);
      restore(back);
      toast("Stash restored");
    } else {
      setText("");
      setAttached([]);
      close();
    }
    return (failed: string, files: Attachment[]) => {
      const el = box.current;
      if (back && el && (textNow.current.trim() || attachedNow.current.length))
        setStash({ text: textNow.current, attached: attachedNow.current, caret: el.caret() });
      setText(failed);
      setAttached(files);
    };
  }

  function restore(back: Stash) {
    setText(back.text);
    setAttached(back.attached);
    close();
    requestAnimationFrame(() => box.current?.setCaret(back.caret));
  }

  // ↑ on the box's first line while messages wait: they come back into the box, above what is typed, to edit.
  async function takeBack() {
    const back = await s.withdraw();
    if (!back) return;
    setText((now) => [back.text, now].filter(Boolean).join("\n"));
    setAttached((now) => [...back.attached, ...now]);
    requestAnimationFrame(() => box.current?.setCaret(back.text.length));
  }

  function leaveUnread(files: Attached[]) {
    for (const a of files) void a.ready?.then((read) => read || setAttached((now) => now.filter((x) => x !== a)));
  }

  function attach(files: Iterable<File>) {
    const list = [...files], has = attached.reduce((n, a) => n + a.size, 0), adds = list.reduce((n, f) => n + f.size, 0);
    if (!list.length) return;
    touched();
    if (has + adds > MAX_ATTACHED) return toast(`A message carries up to ${megabytes(MAX_ATTACHED)} of files${has ? `, and ${megabytes(has)} is attached already` : ""}.`);
    const adding = list.map(attaching);
    setAttached((now) => [...now, ...adding]);
    leaveUnread(adding);
  }

  return (
    <ComposerFrame ref={root} xstyle={[fr.composer, inInbox && fr.composerInbox]} onPointerDownCapture={() => { if (voice.session === s) voice.cancel(); }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void attach(e.dataTransfer.files); }}>
      <Strip s={s} steps={steps} live={live} mates={mates} open={part} setOpen={setPart} />
      <Chips s={s} />
      {picks.length > 0 && (
        <PickList>
          {picks.map((p, n) => (
            <Fragment key={p.insert}>
              {p.group && p.group !== picks[n - 1]?.group && <PickHead>{p.group}</PickHead>}
              <PickRow hook={p.issue ? "pick-issue" : undefined} issue={Boolean(p.issue)} on={n === at} onMouseDown={(e) => { e.preventDefault(); choose(p); }} onMouseEnter={() => setAt(n)}>
                {p.issue ? (
                  <>
                    <StateIcon state={p.issue.state} xstyle={fr.pickState} />
                    <PickId>{p.issue.id}</PickId>
                    <PickTitle>{p.label}</PickTitle>
                  </>
                ) : (
                  <>
                    <PickLabel only={!p.hint}><bdi dir="ltr">{p.label}</bdi></PickLabel>
                    {p.hint && <PickHint>{p.hint}</PickHint>}
                  </>
                )}
              </PickRow>
            </Fragment>
          ))}
        </PickList>
      )}
      {attached.length > 0 && (
        <div {...stylex.props(cs.attached)}>
          {attached.map((a, n) => (
            <Thumb key={n} url={a.url} name={a.name} kind={kindOf(a.name)} reading={Boolean(a.ready)} fileIcon={GLYPH.file}
              onRemove={() => setAttached(attached.filter((_, k) => k !== n))} />
          ))}
        </div>
      )}
      <ComposerText onPointerDownCapture={touched} onKeyDownCapture={touched} onPasteCapture={touched}>
        <ComposerInput box={box} value={text} known={known} heard={heard} onFiles={(files) => void attach(files)}
          placeholder={s.meta?.teammate ? `Message ${s.meta.teammate}` : s.working ? "Queue a message for when it's ready…" : begins ? (s.meta?.agent ? `Message ${s.meta.agent}` : "Ask anything, or @ an agent") : "Reply…"}
          onChange={(next, caret) => { setText(next); void complete(tokenAt(next, caret)); }}
          onKey={(e) => {
            const el = box.current!;
            const was = mates?.selected;
            if (mates?.key(e, !text.trim() && !attached.length, !queued, (m) => openSession(m.session))) {
              e.preventDefault();
              setPart((now) => (mates.selected ? "mates" : was && e.key === "ArrowUp" ? null : now));
              return;
            }
            if (was && !mates!.selected) setPart(null);
            const whole = token?.kind === "value" && picks[at]?.label.toLowerCase() === token.word.toLowerCase();
            if (picks.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              setAt(e.key === "ArrowDown" ? (at + 1) % picks.length : (at <= 0 ? picks.length : at) - 1);
              requestAnimationFrame(() => root.current?.querySelector("[role=option][aria-selected=true]")?.scrollIntoView({ block: "nearest" }));
            } else if (picks.length && e.key === "Tab" && extend()) {
              e.preventDefault();
            } else if (picks.length && (e.key === "Tab" || (e.key === "Enter" && at >= 0 && !whole))) {
              e.preventDefault();
              choose(picks[Math.max(at, 0)]);
            } else if (e.key === "Enter" && e.ctrlKey && s.working) {
              e.preventDefault();
              void sendNow();
            } else if (e.key === "Enter" && e.ctrlKey && empty && pressStep(el.el()!)) {
              e.preventDefault();
            } else if (e.key === "Enter" && enterSends(e)) {
              e.preventDefault();
              void send();
            } else if (e.key === "ArrowUp" && queued && el.onFirstLine()) {
              e.preventDefault();
              void takeBack();
            } else if (e.ctrlKey && !e.shiftKey && !e.altKey && e.code === "KeyC" && s.working && !el.selected()) {
              e.preventDefault(); // a terminal's Ctrl C; with text selected it copies
              void s.interrupt();
            } else if (e.ctrlKey && !e.shiftKey && !e.altKey && e.code === "KeyU") {
              e.preventDefault(); // Slack's key to upload a file, and not the browser's page source
              picker.current?.click();
            } else if (e.ctrlKey && !e.shiftKey && !e.altKey && e.code === "KeyD" && root.current?.querySelector("[data-start-in]")) {
              e.preventDefault(); // and not the browser's bookmark; the folder picker, while the chat has not started
              root.current.querySelector<HTMLElement>("[data-start-in]")!.click();
            } else if (e.ctrlKey && !e.shiftKey && !e.altKey && e.code === "KeyS") {
              e.preventDefault(); // and not the browser's Save page
              swapStash();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation(); // the frame's Esc would also leave the page: that is the next Esc's to do
              if (picks.length) close();
              else if (voice.session === s) voice.discard();
              else el.blur();
            }
          }} />
      </ComposerText>
      {/* A tap on its buttons leaves the box focused: on a phone, the box losing focus brings the tabs back, which
          moved the button up before the tap's click reached it, so the first tap did nothing (25 Oct). */}
      <ComposerFoot>
        <FileButton title="Attach a file  Ctrl U" inputRef={picker} onFiles={(files) => void attach(files)}>{GLYPH.plus}</FileButton>
        {fresh(s) && <StartIn s={s} />}
        {stash && (
          <FootChip kind="shrinks" xstyle={cs.stashed} title={`${text.trim() || attached.length ? "Swap with the stash" : "Bring back the stash"}  Ctrl S`} onClick={swapStash}>
            {cloneElement(GLYPH.archive, sx("glyph", cs.chipGlyph))}<span {...stylex.props(cs.chipText)}>{stash.text.trim().split("\n")[0] || `${stash.attached.length} ${stash.attached.length === 1 ? "file" : "files"}`}</span>
          </FootChip>
        )}
        <ComposerSpacer />
        <Used s={s} />
        <Runs s={s} />
        {s.working && (
          <RoundButton kind="stop" title="Stop  Ctrl C" onClick={() => void s.interrupt()}
            icon={<svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor"><rect x="1" y="1" width="8" height="8" rx="1.5" /></svg>} />
        )}
        {canTalk && <Dictate s={s} ear={ear} focus={() => { if (!phone.matches) box.current?.focus(); }} />}
        <RoundButton kind="send" title={s.working ? "Queue  Enter\nSend now  Ctrl Enter" : "Send  Enter"} aria-label="Send"
          disabled={empty} onClick={() => void send()} icon={GLYPH.send}>{voice.session === s && voice.counting && <Countdown />}</RoundButton>
      </ComposerFoot>
    </ComposerFrame>
  );
});

// A chat's tabs, icons in its head with their keys in their tooltips, the one shown lit: its own icon in the
// chat, the Changes', and the sidebar's Issues icon for the issue ("icons like curently only, and give it
// shortcuts probably", "we don't clone linear for this one though", the user, 17 Nov, over Linear's pills under the head).
const TAB_BUTTONS = {
  chat: { icon: GLYPH.chat, label: "Chat", also: " or Ctrl ⇧ L" },
  issue: { icon: ISSUES_ICON, label: "Issue", also: "" },
  changes: { icon: GLYPH.changes, label: "Changes", also: " or Ctrl ⇧ G" },
} as const;

const TabButton = observer(function TabButton({ id, tab, at }: { id: string; tab: Tab | null; at: number }) {
  const on = (dock.tabs[id] ?? null) === tab, { icon, label, also } = TAB_BUTTONS[tab ?? "chat"];
  return (
    <HeadTab hook={`half-${tab ?? "chat"}`} on={on} icon={icon} title={`${label}  ${at}${also}`} onClick={() => dock.setTab(id, tab)} />
  );
});

// A new desk chat that nobody has written in yet: its first message makes it plain, or an agent's.
const fresh = (s: LiveSession) => Boolean(s.meta?.chat && !s.meta.agent && !s.meta.bare && !s.meta.issue) && quiet(s);

// The folder the chat runs in: a new chat's is the home folder, until one is picked.
const startsIn = (s: LiveSession) => (fresh(s) && !s.meta?.picked ? "~" : s.meta?.folder ?? "");

// The chip by +, until the first message: the folder the chat runs in, picked as an issue's is.
const StartIn = observer(function StartIn({ s }: { s: LiveSession }) {
  const now = startsIn(s);
  return (
    <FootChip kind="shrinks" title="The folder this chat runs in  Ctrl D" data-start-in
      onClick={(e) => { if (!toggled(e.currentTarget)) folderMenu(now, e.currentTarget, (f) => {
        s.startIn(f);
        requestAnimationFrame(focusComposer); // back to typing the first message
      }); }}>
      {cloneElement(GLYPH.folder, sx("glyph", cs.chipGlyph))}<span {...stylex.props(cs.chipText, cs.folderText)}><bdi>{now}</bdi></span>
      <svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 6.5L8 10l3.5-3.5" /></svg>
    </FootChip>
  );
});

// The 5 hours and the week hold for the whole
// account, so they sit in the window's bar, as the live profile's (frame/StatusBar.tsx; 1 Nov: "so only 5hourly usage
// and weekly usage move to global status bar").
const Used = observer(function Used({ s }: { s: LiveSession }) {
  const [open, setOpen] = useState(false);
  const context = s.meta?.usage?.context;
  if (!context) return null;
  const { window, compactsAt } = scale(context);
  return (
    <QuietButton kind="bare" onClick={(e) => { if (openContext(e.currentTarget, s, () => setOpen(false))) setOpen(true); }}>
      <Gauge word={phone.matches ? "" : "Context"} percent={(context.tokens / window) * 100}
        text={phone.matches ? "" : tokens(context.tokens)} open={open}
        title={`Context: ${tokens(context.tokens)} of ${tokens(window)}${compactsAt ? `, auto-compacts at ${tokens(compactsAt)}` : ""}`} />
    </QuietButton>
  );
});

// A number shown outright: a ring and its percent, after its grey word, named on hover (the composer's context, the
// window bar's profile numbers). The text replaces the percent where it says more, as api's dollars left, or a dash
// for a meter not read. No colour at any number: "i kinda hate the warning stuff. just gimme the number" (17 Oct), and
// "coloring is bad. usually we should use black and white" (1 Nov).
export function Gauge({ word, percent, text, open, title }: { word: string; percent?: number; text?: string; open: boolean; title: string }) {
  return (
    <span title={title} {...stylex.props(cs.gauge, open && cs.gaugeOpen)}>
      {word && <span {...stylex.props(cs.gaugeWord)}>{word}</span>}{percent !== undefined && <Ring percent={percent} />}{text ?? `${percent}%`}
    </span>
  );
}

export function Ring({ percent }: { percent: number }) {
  const r = 5.25, round = 2 * Math.PI * r;
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" strokeWidth="1.75">
      <circle cx="7" cy="7" r={r} stroke="var(--text-5)" />
      {percent > 0 && <circle cx="7" cy="7" r={r} stroke="currentColor" strokeLinecap="round" transform="rotate(-90 7 7)"
        strokeDasharray={`${(round * Math.min(percent, 100)) / 100} ${round}`} />}
    </svg>
  );
}

const Runs = observer(function Runs({ s, raised }: { s: LiveSession; raised?: boolean }) {
  const [open, setOpen] = useState(false);
  const runs = s.meta?.runs;
  useEffect(() => void loadModels().catch(() => {}), []);
  if (!runs) return null;
  const effort = (open && slidingTo()) || runs.effort;
  return (
    <FootChip kind="model" open={open} raised={raised} title="Model and effort" aria-expanded={open}
      onClick={(e) => {
        void openModels(e.currentTarget, s, setOpen);
        if (!phone.matches) focusComposer();
      }}>
      {runs.name}{effort && <span {...stylex.props(cs.effort, open && cs.effortOpen)}>{effortName(effort)}</span>}
    </FootChip>
  );
});


const MOVING = "@media (prefers-reduced-motion: no-preference)";
const fade = stylex.keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });
const rise = stylex.keyframes({ from: { opacity: 0, transform: "translateY(4px)" }, to: { opacity: 1, transform: "none" } });
const shimmer = stylex.keyframes({ from: { backgroundPosition: "150% 0" }, to: { backgroundPosition: "-50% 0" } });
const reply = stylex.keyframes({ from: { transform: "translateY(10px)" } });

const st = stylex.create({
  rises: {
    animationName: { default: rise, [media.still]: "none" },
    animationDuration: { default: "0.18s", [media.still]: "0s" },
    animationTimingFunction: "ease",
    animationFillMode: { default: "both", [media.still]: "none" },
  },
  fold: { fontSize: type["--font-size-sm"], color: color["--text-3"] },
  failed: { color: color["--state-waiting"] },
  contextName: { flex: "none", fontWeight: type["--weight-medium"], color: color["--text-1"] },
  contextFirst: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  now: {
    width: "fit-content",
    maxWidth: "calc(100% - 6px)",
    marginTop: 0,
    marginRight: 0,
    marginBottom: 0,
    marginLeft: 6,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: type["--font-size-xs"],
    color: { default: color["--text-4"], [MOVING]: "transparent" },
    animationName: { default: fade, [MOVING]: `${fade}, ${shimmer}` },
    animationDuration: { default: "0.2s", [MOVING]: "0.2s, 2s" },
    animationTimingFunction: { default: "ease", [MOVING]: "ease, linear" },
    animationIterationCount: { default: "1", [MOVING]: "1, infinite" },
    "--shimmer": { default: null, [MOVING]: color["--text-4"] },
    "--shimmer-band": { default: null, [MOVING]: color["--text-1"] },
    backgroundImage: { default: null, [MOVING]: "linear-gradient(90deg, var(--shimmer) 40%, var(--shimmer-band) 50%, var(--shimmer) 60%)" },
    backgroundPosition: { default: null, [MOVING]: "0 0" },
    backgroundSize: { default: null, [MOVING]: "200% 100%" },
    backgroundClip: { default: null, [MOVING]: "text" },
    WebkitBackgroundClip: { default: null, [MOVING]: "text" },
  },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: 1,
    marginTop: 4,
    marginRight: 0,
    marginBottom: 0,
    marginLeft: 6,
    paddingLeft: 10,
    borderLeftWidth: 1,
    borderLeftStyle: "solid",
    borderLeftColor: color["--border-2"],
    animationName: fade,
    animationDuration: "0.15s",
    animationTimingFunction: "ease",
  },
  detail: {
    maxHeight: 240,
    marginTop: 2,
    marginRight: 0,
    marginBottom: 6,
    marginLeft: 6,
    paddingBlock: 8,
    paddingInline: 10,
    overflow: "auto",
    borderRadius: radius["--radius-control"],
    backgroundColor: color["--bg-raised"],
    fontFamily: type["--mono"],
    fontSize: "11.5px",
    fontWeight: "normal",
    fontStyle: "normal",
    lineHeight: 1.5,
    color: color["--text-2"],
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },
  result: { color: color["--text-3"] },
  cmds: {
    marginBlock: 4,
    marginInline: 0,
    paddingBlock: 2,
    paddingInline: 6,
    fontFamily: type["--mono"],
    fontSize: "12.5px",
    fontWeight: "normal",
    fontStyle: "normal",
    lineHeight: "19px",
    color: color["--text-3"],
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },
  cmdNext: { marginTop: 14 },
  dim: { color: color["--text-4"] },
  cmdLine: { color: color["--text-1"] },
  thought: {
    marginTop: 2,
    marginRight: 0,
    marginBottom: 4,
    marginLeft: 0,
    paddingBlock: 0,
    paddingInline: 6,
    whiteSpace: "pre-wrap",
    fontSize: type["--font-size-xs"],
    lineHeight: 1.5,
    color: color["--text-3"],
  },
  agentIcon: { width: 14, height: 14 },
  agentCount: { flex: "none", marginLeft: "auto", fontVariantNumeric: "tabular-nums", color: color["--text-4"] },
  peek: {
    display: "flex",
    flexDirection: "column",
    marginTop: 0,
    marginRight: 0,
    marginBottom: 4,
    marginLeft: 13,
    paddingLeft: 10,
    borderLeftWidth: 1,
    borderLeftStyle: "solid",
    borderLeftColor: color["--border-2"],
  },
  peekRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    height: 20,
    margin: 0,
    paddingBlock: 0,
    paddingInline: 6,
    fontSize: type["--font-size-xs"],
    color: color["--text-4"],
    whiteSpace: "nowrap",
  },
  agentNone: {
    marginTop: 2,
    marginRight: 0,
    marginBottom: 6,
    marginLeft: 6,
    fontSize: type["--font-size-xs"],
    color: color["--text-4"],
  },
  working: { display: "flex", alignItems: "center", gap: 8, margin: 0, fontSize: type["--font-size-sm"], color: color["--text-3"] },
  workingFor: { fontVariantNumeric: "tabular-nums", color: color["--text-4"] },
  workingKey: { marginLeft: "auto", fontSize: 11, color: color["--text-4"] },
  runIcon: { flex: "none", display: "inline-flex" },
  runName: { flex: "none", fontWeight: type["--weight-medium"], color: color["--text-2"] },
  runWhat: { flex: "0 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
  runDoing: { flex: "1 1 0", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", color: color["--text-4"] },
  runTime: { flex: "none", display: "inline-flex", gap: 10, marginLeft: "auto", fontVariantNumeric: "tabular-nums", color: color["--text-4"] },
});

const rp = stylex.create({
  reply: {
    fontSize: type["--font-size-lg"],
    lineHeight: "24px",
    letterSpacing: "-0.1px",
    fontWeight: part["--chat-weight"],
    color: color["--text-1"],
    overflowWrap: "anywhere",
  },
  agent: {
    marginTop: 2,
    marginRight: 0,
    marginBottom: 6,
    marginLeft: 0,
    paddingBlock: 0,
    paddingInline: 6,
    fontSize: type["--font-size-sm"],
    lineHeight: "20px",
    color: color["--text-2"],
  },
  card: { marginTop: 0, marginBottom: 0, paddingInline: 0 },
  sent: { fontSize: type["--font-size-md"], lineHeight: "22px" },
  said: { alignSelf: "stretch" },
  streaming: {
    animationName: { default: reply, [media.still]: "none" },
    animationDuration: { default: "1.1s", [media.still]: "0s" },
    animationTimingFunction: { default: "linear(0, .0049, .019, .0412, .0706, .1061, .1469, .1921, .2407, .292, .3452, .3997, .4547, .5097, .5642, .6177, .6698, .72, .7681, .8139, .8571, .8975, .935, .9696, 1.0011, 1.0296, 1.055, 1.0775, 1.0971, 1.1139, 1.1279, 1.1394, 1.1484, 1.1551, 1.1597, 1.1623, 1.163, 1.1621, 1.1598, 1.1561, 1.1512, 1.1454, 1.1387, 1.1313, 1.1234, 1.115, 1.1063, 1.0974, 1.0884, 1.0794, 1.0706, 1.0619, 1.0534, 1.0452, 1.0374, 1.03, 1.0229, 1.0164, 1.0103, 1.0047, .9996, .9949, .9908, .9872, .984, .9813, .979, .9772, .9757, .9747, .9739, .9735, .9734, .9736, .974, .9746, .9754, .9764, .9774, .9787, .98, .9813, .9827, .9842, .9857, .9871, .9886, .99, .9914, .9927, .994, .9952, .9963, .9974, .9984, .9993, 1.0001, 1.0009, 1.0015, 1.0021, 1.0026, 1.0031, 1.0034, 1.0037, 1.004, 1.0041, 1.0043, 1, 1, 1)", [media.still]: "ease" },
  },
  context: {
    marginTop: 6,
    marginRight: 0,
    marginBottom: 0,
    marginLeft: 6,
    fontSize: type["--font-size-md"],
    lineHeight: "22px",
    color: color["--text-2"],
  },
});


const ms = stylex.create({
  you: { display: "flex", flexDirection: "column", alignItems: part["--you-align"] as "flex-end", gap: 3 },
  bubble: {
    maxWidth: part["--you-max"],
    boxSizing: "border-box",
    paddingBlock: 7,
    paddingInline: 11,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--you-border"],
    borderRadius: part["--you-radius"],
    backgroundColor: color["--you-bg"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-md"],
    fontWeight: part["--chat-weight"],
    lineHeight: "21px",
    color: color["--text-1"],
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    transitionProperty: "color, background-color, border-color",
    transitionDuration: "0.3s, 0.3s, 0.3s",
    transitionTimingFunction: "ease, ease, ease",
    transitionDelay: "0s, 0s, 0s",
  },
  folded: {
    display: "block",
    maxHeight: 110,
    overflow: "hidden",
    WebkitMaskImage: `linear-gradient(to bottom, ${color["--text-1"]} 60%, transparent)`,
    maskImage: `linear-gradient(to bottom, ${color["--text-1"]} 60%, transparent)`,
  },
  bubbleQueued: { backgroundColor: "transparent", backgroundPosition: "0 0", borderStyle: "dashed", borderColor: color["--border-3"], color: color["--text-3"] },
  thumbs: { display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 4 },
  thumbsComing: { minHeight: 120 },
  thumb: { display: "block", maxWidth: 160, maxHeight: 120, borderRadius: radius["--radius-field"], cursor: "zoom-in", objectFit: "cover" },
  photos: { alignItems: "flex-start" },
  photo: { display: "block", maxWidth: "100%", maxHeight: 420, borderRadius: radius["--radius-field"], cursor: "zoom-in" },
  files: { display: "block", fontSize: type["--font-size-xs"], color: color["--text-3"] },
  abouts: { display: "flex", flexWrap: "wrap", gap: space["--space-4"], paddingBottom: space["--space-6"] },
  about: { display: "inline-flex", alignItems: "center", gap: space["--space-4"], boxSizing: "border-box", maxWidth: "100%", height: 24, paddingInline: space["--space-8"], borderRadius: radius["--radius-control"], backgroundColor: color["--bg-hover"], fontSize: type["--font-size-xs"], color: color["--text-2"] },
  aboutText: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  filesQueued: { color: color["--text-4"] },
  lightbox: {
    position: "fixed",
    inset: 0,
    zIndex: 1000,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color["--overlay"],
    WebkitBackdropFilter: "blur(2px)",
    backdropFilter: "blur(2px)",
    cursor: "zoom-out",
    outline: "none",
  },
  big: { maxWidth: "92vw", maxHeight: "92vh", borderRadius: radius["--radius-control"] },
  queued: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-3"],
  },
  queuedGlyph: { width: 13, height: 13 },
  edit: {
    alignSelf: "stretch",
    display: "flex",
    flexDirection: "column",
    gap: 8,
    paddingTop: 10,
    paddingRight: 10,
    paddingBottom: 10,
    paddingLeft: 12,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--border-2"],
    borderRadius: part["--you-radius"],
    backgroundColor: color["--bg-raised"],
  },
  editBox: {
    width: "100%",
    maxHeight: "40vh",
    boxSizing: "border-box",
    padding: 0,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    outline: "none",
    resize: "none",
    fieldSizing: "content",
    backgroundColor: "transparent",
    backgroundPosition: "0 0",
    fontFamily: type["--font"],
    fontSize: type["--font-size-md"],
    fontWeight: type["--weight-regular"],
    lineHeight: "21px",
    color: color["--text-1"],
  },
  editFoot: { display: "flex", alignItems: "center", gap: 6 },
  editNote: { flex: 1, fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "16px", color: color["--text-3"] },
  said: { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2 },
  actions: {
    display: "flex",
    height: 24,
    marginLeft: -6,
    opacity: { default: 0, [stylex.when.ancestor(":hover")]: 1, ":focus-within": 1, [media.touch]: 1 },
    transitionProperty: "opacity",
    transitionDuration: motion["--duration-quick"],
  },
  actionsMine: { marginTop: 0, marginRight: -6, marginBottom: 0, marginLeft: 0 },
  shown: { opacity: 1 },
  time: {
    paddingBlock: 0,
    paddingInline: 6,
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "24px",
    color: color["--text-4"],
    whiteSpace: "nowrap",
  },
  timeMine: { order: 1 },
  note: { margin: 0, textAlign: "center", fontSize: type["--font-size-xs"], color: color["--text-3"] },
  root: { display: "flex", justifyContent: "center", columnGap: space["--space-8"], minWidth: 0, cursor: "pointer" },
  rootCut: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  rootWhole: { minWidth: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
  rootExit: { flex: "none" },
  sent: {
    paddingTop: 12,
    paddingRight: 16,
    paddingBottom: 14,
    paddingLeft: 16,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--border-3"],
    borderRadius: radius["--radius-card"],
    backgroundColor: color["--bg-raised"],
  },
  sentHead: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    margin: 0,
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-3"],
  },
  sentLine: { paddingLeft: 2 },
  sentTop: { marginBottom: 10 },
  sentGlyph: { width: 14, height: 14 },
  sentName: { color: color["--text-2"] },
  sentWhen: { fontWeight: type["--weight-regular"] },
  details: { marginTop: 10, marginRight: 0, marginBottom: 0, marginLeft: 0 },
  summary: {
    width: "fit-content",
    marginBottom: { default: null, ":is([open] > *)": 8 },
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    color: { default: color["--text-3"], ":hover": color["--text-2"] },
    cursor: "pointer",
  },
});

const cs = stylex.create({
  attached: { display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 },
  stashed: { maxWidth: 240 },
  chipGlyph: { width: 14, height: 14 },
  chipText: { overflow: "hidden", textOverflow: "ellipsis" },
  folderText: { direction: { default: null, [media.phone]: "rtl" } },
  effort: { color: color["--text-4"] },
  effortOpen: { color: color["--text-3"] },
  gauge: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    height: 28,
    paddingBlock: 0,
    paddingInline: 6,
    borderRadius: radius["--radius-control"],
    backgroundColor: { default: null, ":hover": color["--bg-icon-hover"] },
    fontSize: type["--font-size-xs"],
    color: { default: color["--text-3"], ":hover": color["--text-1"] },
    fontVariantNumeric: "tabular-nums",
    cursor: "default",
  },
  gaugeOpen: { backgroundColor: color["--bg-icon-hover"], color: color["--text-1"] },
  gaugeWord: { display: { default: "inline", "@container (max-width: 480px)": "none" }, marginRight: 2, color: color["--text-4"] },
});

const ak = stylex.create({
  card: {
    flex: "none",
    boxSizing: "border-box",
    width: `min(${size["--column"]}, calc(100% - 48px))`,
    maxHeight: "45vh",
    overflow: "auto",
    marginTop: 0,
    marginInline: "auto",
    marginBottom: 8,
    padding: 12,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--border-2"],
    borderRadius: part["--ask-radius"],
    backgroundColor: color["--bg-raised"],
    animationName: { default: rise, [media.still]: "none" },
    animationDuration: { default: "0.18s", [media.still]: "0s" },
    animationTimingFunction: "ease",
  },
  next: { marginTop: 14 },
  header: { display: "inline-block", marginBottom: 4, fontFamily: type["--font"], fontSize: 11, fontWeight: type["--weight-medium"], lineHeight: "normal", color: color["--text-3"] },
  what: {
    marginTop: 0,
    marginInline: 0,
    marginBottom: 8,
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    lineHeight: 1.45,
    color: color["--text-1"],
  },
  options: { display: "flex", flexDirection: "column", gap: 6 },
  input: {
    maxHeight: 160,
    margin: 0,
    padding: 8,
    overflow: "auto",
    borderRadius: radius["--radius-control"],
    backgroundColor: color["--bg-panel"],
    fontFamily: type["--mono"],
    fontSize: "11.5px",
    fontWeight: 400,
    lineHeight: 1.5,
    color: color["--text-2"],
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },
  buttons: { display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 10 },
});

const FILL: CSSProperties = { background: "var(--panel-fill)" };

const NARROW = "@media (min-width: 641px) and (max-width: 900px)";

const fr = stylex.create({
  composer: { zIndex: { default: 1, ":has(.strip-pop)": 3 } },
  composerInbox: { marginBottom: 30 },
  dock: {
    position: "fixed",
    top: { default: part["--panel-top"], [media.phone]: 0 },
    right: { default: 8, [media.phone]: 0 },
    bottom: { default: "var(--status-bar-h)", [media.phone]: part["--floor"] },
    left: { default: "var(--side-w)", [NARROW]: 8, [media.phone]: 0 },
    zIndex: 5,
    boxSizing: "border-box",
    display: "none",
    flexDirection: "column",
    overflow: "hidden",
    borderWidth: { default: "0.5px", [media.phone]: 0 },
    borderStyle: { default: "solid", [media.phone]: "none" },
    borderColor: { default: color["--panel-edge"], [media.phone]: color["--panel-edge-phone"] },
    borderRadius: { default: radius["--radius-panel"], [media.phone]: 0 },
    boxShadow: { default: shadow["--shadow-panel"], [media.phone]: "none" },
    transitionProperty: { default: "left", [media.still]: "none" },
    transitionDuration: { default: motion["--duration-resize"], [media.still]: "0s" },
    transitionTimingFunction: motion["--ease-resize"],
    viewTransitionName: "chat",
  },
  shown: { display: "flex" },
  split: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 },
  view: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
    minHeight: 0,
    animationName: { default: fade, [media.still]: "none" },
    animationDuration: { default: "0.18s", [media.still]: "0s" },
    animationTimingFunction: "ease",
  },
  viewFull: { flex: 1, height: "100%" },
  viewCovered: { flex: "none", height: "auto" },
  gone: { display: "none" },
  head: {
    flex: "none",
    display: "flex",
    alignItems: "center",
    gap: 8,
    height: 44,
    paddingBlock: 0,
    paddingRight: 8,
    paddingLeft: 14,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: color["--border-1"],
  },
  title: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontFamily: type["--font-title"],
    fontSize: part["--chat-title-size"],
    fontWeight: part["--chat-title-weight"],
    lineHeight: "normal",
  },
  titleText: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: color["--text-1"], textDecoration: "none" },
  headBegins: { display: { default: "none", [media.phone]: "flex" }, justifyContent: "space-between", borderBottomWidth: 0 },
  headId: { flex: "none", display: { default: null, [media.phone]: "none" }, whiteSpace: "nowrap", color: color["--text-1"] },
  afterId: { marginLeft: { default: -6, [media.phone]: -8 } },
  titleInput: {
    display: "inline-block",
    boxSizing: "content-box",
    width: "auto",
    minWidth: 0,
    maxWidth: "100%",
    height: part["--chat-title-height"],
    marginLeft: -8,
    paddingBlock: 0,
    paddingInline: 8,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-control"],
    outline: "none",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    textDecoration: "none",
    fieldSizing: "content",
    backgroundColor: { default: "transparent", ":hover": color["--btn-ghost-hover"], ":focus": color["--bg-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial", ":focus": "initial" },
    fontFamily: type["--font-title"],
    fontSize: part["--chat-title-size"],
    fontWeight: part["--chat-title-weight"],
    fontStyle: "normal",
    lineHeight: part["--chat-title-height"],
    color: color["--text-1"],
  },
  pickState: { flex: "none" },
  landStep: { marginLeft: "auto" },
  headStep: { flex: "none" },
  folder: {
    flex: "none",
    display: { default: null, [media.phone]: "none" },
    maxWidth: "40%",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    color: color["--text-3"],
  },
  tabs: { flex: "none", display: "flex", gap: 2 },
  acts: { flex: "none", display: { default: "flex", ":empty": "none" }, gap: 6 },
  scroll: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    overflowX: "hidden",
    overflowY: "auto",
    overscrollBehavior: "contain",
    scrollbarGutter: "stable",
    outlineWidth: 0,
    outlineStyle: "none",
    outlineColor: "currentcolor",
  },
  convo: {
    flex: "1 0 auto",
    display: "flex",
    flexDirection: "column",
    gap: 14,
    boxSizing: "border-box",
    width: "100%",
    maxWidth: 808,
    marginBlock: 0,
    marginInline: "auto",
    paddingTop: 32,
    paddingInline: 24,
    paddingBottom: "var(--foot-fade)",
  },
  empty: { marginBlock: 48, marginInline: 12, textAlign: "center", fontSize: type["--font-size-sm"], color: color["--text-3"] },
  late: { animationName: fade, animationDuration: motion["--duration-move"], animationDelay: "0.4s", animationFillMode: "both" },
  foot: { position: "sticky", bottom: 0, zIndex: 1, display: "flex", flexDirection: "column" },
  convoBegins: { flex: "42 1 0", position: "relative", minHeight: 296, paddingTop: 0, paddingBottom: 0 },
  footBegins: { flex: "58 1 0", "--composer-room": "42px", "::before": { display: "none" } },
  mark: {
    position: "absolute",
    bottom: -84,
    left: "50%",
    width: 336,
    height: 336,
    marginLeft: -168,
    color: color["--border-2"],
    pointerEvents: "none",
    maskImage: "linear-gradient(black, transparent 60%)",
  },
  mateHead: { paddingLeft: 8 },
  mateTitle: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    gap: 12,
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
  },
  mateBack: { gap: 4, paddingLeft: 4 },
  mateName: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: color["--text-1"] },
  mateModel: {
    flex: "none",
    display: { default: "inline-flex", [media.phone]: "none" },
    alignItems: "center",
    height: 22,
    paddingBlock: 0,
    paddingInline: 8,
    borderRadius: radius["--radius-pill"],
    backgroundColor: color["--bg-hover"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    color: color["--text-2"],
  },
  mateState: {
    flex: "none",
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "normal",
    fontVariantNumeric: "tabular-nums",
    color: color["--text-3"],
  },
  mateStopText: { display: { default: null, [media.phone]: "none" } },
  land: {
    position: "relative",
    boxSizing: "border-box",
    width: { default: `min(${size["--column"]}, calc(100% - 48px))`, [media.phone]: "calc(100% - 16px)" },
    marginTop: 0,
    marginInline: "auto",
    marginBottom: -14,
    paddingTop: 10,
    paddingInline: 14,
    paddingBottom: 26,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--border-2"],
    borderBottomWidth: 0,
    borderBottomStyle: "none",
    borderBottomColor: "currentcolor",
    borderTopLeftRadius: part["--land-radius-top"],
    borderTopRightRadius: part["--land-radius-top"],
    borderBottomLeftRadius: part["--land-radius-bottom"],
    borderBottomRightRadius: part["--land-radius-bottom"],
    backgroundColor: color["--bg-panel"],
  },
});
