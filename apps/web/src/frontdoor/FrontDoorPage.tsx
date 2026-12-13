import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { postJson, reason } from "../api/http";
import { usePage } from "../api/page";
import { Go } from "../app/nav";
import { useSplash } from "../app/splash";
import { Bar } from "../frame/Bar";
import { age, needing } from "../frame/sessionList";
import type { State } from "../lib/desk";
import { AskCard, Composer, focusComposer, Reply, shotsIn, Working, You } from "../sessions/Dock";
import { live, useLive, type LiveSession } from "../sessions/live";
import { ui } from "../store/ui";
import { GLYPH, StateIcon } from "../ui/icons";
import { toast } from "../ui/toast";
import { color, motion, radius, shadow, space, type } from "../ui/tokens.stylex";

type Need = "waiting" | "replied" | "approve" | "working";
interface IssueRef { id: string; state: State }
interface Card { session: string; url: string; title: string; lead: string | null; issue: IssueRef | null; need: Need; line: string; at: number | null }
interface Job { name: string; line: string; url: string; issue: IssueRef | null; agent: string | null; next: number | null; repeats: string | null }
interface FrontDoorData { door: string | null; needs: Card[]; working: Card[]; later: Job[] }

const AGENT = "front-door";
const DRAFT = "frontDoorDraft";
const URL = "/api/page/front-door";
const BUSY = 3000;
const IDLE = 15_000;
const DOT: Record<Need, string> = { waiting: "asks", replied: "replied", approve: "replied", working: "working" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const phone = matchMedia("(max-width: 640px)");

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

function when(at: number): string {
  const d = new Date(at * 1000);
  const days = Math.round((midnight(d) - midnight(new Date())) / 86_400_000);
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (days === 0) return time;
  if (days === 1) return `Tomorrow ${time}`;
  return days > 1 && days < 7 ? `${DAYS[d.getDay()]} ${time}` : `${MONTHS[d.getMonth()]} ${d.getDate()}, ${time}`;
}

let making: Promise<string | null> | null = null;

const newDraft = () => (making ??= postJson("/sessions/new").then(async (res) => {
  if (!res.ok) {
    toast(await reason(res));
    return null;
  }
  const { id } = (await res.json()) as { id: string };
  localStorage[DRAFT] = id;
  return id;
}).finally(() => (making = null)));

export const FrontDoorPage = observer(function FrontDoorPage() {
  useEffect(() => { document.title = "Front door · desk"; }, []);
  const [draft, setDraft] = useState<string | null>(() => localStorage.getItem(DRAFT));
  const [talking, setTalking] = useState(false);
  const { data, error, reload } = usePage<FrontDoorData>(URL, `${talking}:${needing().map((e) => `${e.session}:${e.need}`).join()}`);
  const session = data ? data.door ?? draft : null;
  const chat = session ? live(session) : null;
  const working = Boolean(chat?.working);
  useEffect(() => setTalking(working), [working]);

  useEffect(() => {
    if (!data) return;
    if (data.door) localStorage.removeItem(DRAFT);
    else if (!draft) void newDraft().then(setDraft);
  }, [data, draft]);

  const busy = working || Boolean(data?.working.length);
  useEffect(() => {
    const every = setInterval(() => { if (!document.hidden) void reload(); }, busy ? BUSY : IDLE);
    return () => clearInterval(every);
  }, [busy, reload]);

  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!data) return;
    known.current ??= new Set();
    for (const c of [...data.needs, ...data.working]) known.current.add(c.session);
    for (const j of data.later) known.current.add(`job:${j.name}`);
  }, [data]);
  const entering = (key: string) => known.current !== null && !known.current.has(key);

  return (
    <>
      <Bar crumb={<span className="bar-title">Front door</span>} />
      <div className={`front-door ${stylex.props(s.scroll).className}`}>
        <div {...stylex.props(s.hero)}>
          {session && <Exchange key={session} id={session} door={Boolean(data?.door)} />}
        </div>
        <div {...stylex.props(s.dock)}>{session && <Talk key={session} id={session} />}</div>
        <div {...stylex.props(s.work)}>
          {data && <Group label="Needs you" count={data.needs.length}>{data.needs.map((c) => <Work key={c.session} card={c} entering={entering(c.session)} />)}</Group>}
          {data && <Group label="Working" count={data.working.length}>{data.working.map((c) => <Work key={c.session} card={c} entering={entering(c.session)} />)}</Group>}
          {data && <Group label="Later" count={data.later.length}>{data.later.map((j) => <Later key={j.name} job={j} entering={entering(`job:${j.name}`)} />)}</Group>}
          {error && !data && <p className="muted list-empty">{error}</p>}
        </div>
      </div>
    </>
  );
});

const Talk = observer(function Talk({ id }: { id: string }) {
  const chat = useLive(id)!;
  useEffect(() => {
    if (chat.loaded && !chat.items.length && !phone.matches) focusComposer();
  }, [chat, chat.loaded]);
  return <Composer s={chat} mates={null} steps={[]} live={chat.working} front={AGENT} />;
});

const Exchange = observer(function Exchange({ id, door }: { id: string; door: boolean }) {
  const chat = useLive(id)!;
  useSplash(!chat.loaded);
  const starting = chat.pending.filter((p) => !p.mid);
  const queued = chat.pending.filter((p) => p.mid);
  const from = chat.items.reduce((at, item, n) => (item.t === "you" ? n : at), -1);
  const asked = starting.length ? null : chat.items[from] ?? null;
  const since = chat.items.slice(Math.max(from, 0));
  const streaming = chat.partial.filter((b) => b.kind === "text");
  const said = starting.length || streaming.length ? null : since.filter((i) => i.t === "text").at(-1) ?? null;
  const shots = said ? shotsIn(since, chat.results, chat.id, chat.working).under.get(said.key) : undefined;
  const turn = starting[0]?.key ?? asked?.key ?? "";
  const quiet = !asked && !said && !streaming.length && !chat.pending.length && !chat.working;

  return (
    <>
      {quiet && chat.loaded && <p {...stylex.props(s.hint)}>Press the mic and talk, or type.</p>}
      {!quiet && (
        <div key={turn} {...stylex.props(s.exchange)}>
          {asked && <You at={asked.key} text={asked.text ?? ""} when={asked.at} files={asked.files}
            thumbs={Array.from({ length: asked.images ?? 0 }, (_, n) => `/api/live/${chat.id}/image/${asked.key}/${n}`)} />}
          {starting.map((p) => <Sent key={p.key} chat={chat} pending={p} />)}
          {said && <Reply key={said.key} at={said.key} msg={said.msg} text={said.text ?? ""} when={said.at} session={chat.id} shots={shots} />}
          {streaming.map((b) => <Reply key={`${b.msg}:${b.index}`} msg={b.msg} text={b.text} streaming />)}
          {queued.map((p) => <Sent key={p.key} chat={chat} pending={p} />)}
          {chat.working && !streaming.length && !chat.asks.length && <Working since={chat.since} status={chat.status} />}
        </div>
      )}
      {door && <Go to={`/sessions/${chat.id}`} {...stylex.props(s.whole)}>Whole chat</Go>}
      {chat.asks.length > 0 && <div {...stylex.props(s.asks)}>{chat.asks.map((a) => <AskCard key={a.id} s={chat} ask={a} />)}</div>}
    </>
  );
});

const Sent = observer(function Sent({ chat, pending }: { chat: LiveSession; pending: LiveSession["pending"][number] }) {
  return <You text={pending.text} thumbs={pending.attached.filter((a) => a.url).map((a) => a.url!)} files={pending.attached.filter((a) => !a.url).map((a) => a.name)}
    queued={chat.working && pending.mid && !pending.lost} lost={pending.lost} onSend={() => void chat.resend(pending)} />;
});

function Group({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  if (!count) return null;
  return (
    <section {...stylex.props(s.group)}>
      <h2 {...stylex.props(s.head)}>{label}<span {...stylex.props(s.count)}>{count}</span></h2>
      <div {...stylex.props(s.grid)}>{children}</div>
    </section>
  );
}

const Tile = observer(function Tile({ at, to, entering, children }: { at: string; to: string; entering: boolean; children: ReactNode }) {
  const [glide] = useState(entering);
  const p = stylex.props(s.card, glide && s.entering, ui.focused === at && s.focused);
  return (
    <Go className={`item ${p.className}`} style={p.style} to={to} data-key={at} onMouseMove={() => { if (ui.focused !== at) ui.focus(at, true); }}>
      {children}
    </Go>
  );
});

function Work({ card, entering }: { card: Card; entering: boolean }) {
  return (
    <Tile at={card.session} to={card.url} entering={entering}>
      <span {...stylex.props(s.top)}>
        <span {...stylex.props(s.mark)}>
          {card.issue ? <StateIcon state={card.issue.state} /> : <span className={`live-dot ${DOT[card.need]}`} />}
        </span>
        <span {...stylex.props(s.id)}>{card.lead ? `with ${card.lead}` : card.issue?.id}</span>
        {card.need === "approve" && <span {...stylex.props(s.tag)}>To approve</span>}
        <span {...stylex.props(s.age)}>{card.at === null ? "" : age(card.at)}</span>
      </span>
      <span {...stylex.props(s.title)}>{card.title || "Untitled"}</span>
      {card.line && <span {...stylex.props(s.line, card.need === "waiting" && s.waiting)}>{card.line}</span>}
    </Tile>
  );
}

function Later({ job, entering }: { job: Job; entering: boolean }) {
  return (
    <Tile at={`job:${job.name}`} to={job.url} entering={entering}>
      <span {...stylex.props(s.top)}>
        <span {...stylex.props(s.mark, s.clock)}>{GLYPH.clock}</span>
        <span {...stylex.props(s.id)}>{job.issue?.id ?? job.agent}</span>
        {job.repeats && <span {...stylex.props(s.tag, s.quietTag)} title={job.repeats}>Repeats</span>}
        <span {...stylex.props(s.age, job.next === null && s.waiting)}>{job.next === null ? "Not sent" : when(job.next)}</span>
      </span>
      <span {...stylex.props(s.title, s.message)} title={job.line}>{job.line}</span>
    </Tile>
  );
}

const PHONE = "@media (max-width: 640px)";
const STILL = "@media (prefers-reduced-motion: reduce)";

const glideIn = stylex.keyframes({ from: { opacity: 0, transform: "translateY(12px)" } });

const COLUMN = `min(var(--column), calc(100% - 48px))`;

const s = stylex.create({
  scroll: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflowX: "hidden", overflowY: "auto" },
  hero: {
    display: "flex",
    flexDirection: "column",
    justifyContent: "flex-end",
    flexShrink: 0,
    height: { default: "52%", [PHONE]: "auto" },
    gap: space["--space-8"],
    paddingBlock: space["--space-8"],
    boxSizing: "border-box",
  },
  hint: { margin: 0, marginBlockEnd: space["--space-8"], textAlign: "center", fontSize: type["--font-size-sm"], color: color["--text-3"] },
  exchange: {
    display: "flex",
    flexDirection: "column",
    flexShrink: 1,
    gap: space["--space-12"],
    minHeight: 0,
    maxHeight: { default: null, [PHONE]: "40dvh" },
    width: "min(calc(var(--column) + 16px), calc(100% - 32px))",
    marginInline: "auto",
    paddingInline: space["--space-8"],
    boxSizing: "border-box",
    overflowX: "hidden",
    overflowY: "auto",
    overscrollBehavior: "contain",
    scrollbarWidth: "thin",
    scrollbarColor: "var(--border-3) transparent",
    paddingBlock: space["--space-16"],
    maskImage: "linear-gradient(to bottom, var(--text-1) calc(100% - 16px), transparent)",
  },
  whole: {
    alignSelf: "center",
    flexShrink: 0,
    fontSize: type["--font-size-xs"],
    textDecoration: "none",
    color: { default: color["--text-3"], ":hover": color["--text-1"] },
  },
  asks: { flexShrink: 0, width: COLUMN, marginInline: "auto" },
  dock: {
    position: { default: "static", [PHONE]: "sticky" },
    top: 0,
    bottom: 0,
    zIndex: 2,
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    background: "var(--panel-fill)",
    paddingBlockStart: { default: 0, [PHONE]: space["--space-8"] },
  },
  work: {
    display: "flex",
    flexDirection: "column",
    gap: space["--space-16"],
    width: { default: "min(880px, calc(100% - 48px))", [PHONE]: "calc(100% - 16px)" },
    marginInline: "auto",
    paddingBlock: `${space["--space-8"]} ${space["--space-24"]}`,
  },
  group: { display: "flex", flexDirection: "column", gap: space["--space-8"] },
  head: {
    display: "flex",
    gap: space["--space-6"],
    margin: 0,
    paddingInline: space["--space-4"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    color: color["--text-2"],
  },
  count: { color: color["--text-3"] },
  grid: {
    display: "grid",
    gridTemplateColumns: { default: "repeat(auto-fill, minmax(260px, 1fr))", [PHONE]: "1fr" },
    gap: space["--space-8"],
  },
  card: {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    justifyContent: "flex-start",
    gap: space["--space-6"],
    height: "auto",
    minWidth: 0,
    padding: space["--space-12"],
    borderRadius: radius["--radius-card"],
    backgroundColor: { default: color["--bg-card"], ":hover": color["--bg-hover"] },
    boxShadow: shadow["--shadow-card"],
    color: color["--text-1"],
    textDecoration: "none",
  },
  focused: { backgroundColor: color["--bg-hover"] },
  entering: {
    animationName: { default: glideIn, [STILL]: "none" },
    animationDuration: motion["--duration-move"],
    animationTimingFunction: motion["--ease-glide"],
  },
  top: { display: "flex", alignItems: "center", gap: space["--space-8"], minWidth: 0 },
  mark: { display: "grid", placeItems: "center", flexShrink: 0, width: "16px" },
  clock: { color: color["--text-3"] },
  id: {
    flexGrow: 1,
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    fontSize: type["--font-size-xs"],
    color: color["--text-3"],
  },
  tag: { flexShrink: 0, fontSize: type["--font-size-xs"], color: color["--accent-text"] },
  quietTag: { color: color["--text-3"] },
  age: { flexShrink: 0, whiteSpace: "nowrap", fontSize: type["--font-size-xs"], color: color["--text-3"] },
  title: {
    display: "-webkit-box",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: 2,
    overflow: "hidden",
    overflowWrap: "anywhere",
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    lineHeight: "18px",
  },
  message: { fontWeight: type["--weight-regular"] },
  line: {
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    fontSize: type["--font-size-xs"],
    color: color["--text-3"],
  },
  waiting: { color: color["--warning"] },
});
