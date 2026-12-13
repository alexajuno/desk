import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, useState, type ReactNode } from "react";
import { postJson, reason } from "../api/http";
import { usePage } from "../api/page";
import { Go } from "../app/nav";
import { Bar } from "../frame/Bar";
import { age, needing } from "../frame/sessionList";
import type { State } from "../lib/desk";
import { Composer, focusComposer, openSession } from "../sessions/Dock";
import { useLive } from "../sessions/live";
import { ui } from "../store/ui";
import { GLYPH, StateIcon } from "../ui/icons";
import { toast } from "../ui/toast";
import { color, space, type } from "../ui/tokens.stylex";

type Need = "waiting" | "replied" | "approve" | "working";
interface IssueRef { id: string; state: State }
interface Row { session: string; url: string; title: string; lead: string | null; agent: string | null; issue: IssueRef | null; need: Need; line: string; at: number | null }
interface Job { name: string; line: string; url: string; issue: IssueRef | null; agent: string | null; next: number | null; repeats: string | null }
interface FrontDoorData { door: string | null; needs: Row[]; working: Row[]; later: Job[] }

const AGENT = "front-door";
const DRAFT = "frontDoorDraft";
const URL = "/api/page/front-door";
const BUSY = 3000;
const IDLE = 15_000;
const SHOWN = 8;
const WORKING = 4;
const LATER = 2;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const phone = matchMedia("(max-width: 640px)");

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

function when(at: number): string {
  const d = new Date(at * 1000);
  const days = Math.round((midnight(d) - midnight(new Date())) / 86_400_000);
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (days === 0) return time;
  if (days === 1) return `Tomorrow ${time}`;
  return days > 1 && days < 7 ? `${DAYS[d.getDay()].slice(0, 3)} ${time}` : `${MONTHS[d.getMonth()]} ${d.getDate()}, ${time}`;
}

function moment(now: Date): string {
  const h = now.getHours();
  const part = h < 5 || h >= 22 ? "night" : h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
  return `${DAYS[now.getDay()]} ${part}`;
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
  const { data, error, reload } = usePage<FrontDoorData>(URL, needing().map((e) => `${e.session}:${e.need}`).join());
  const session = data ? data.door ?? draft : null;

  useEffect(() => {
    if (!data) return;
    if (data.door) localStorage.removeItem(DRAFT);
    else if (!draft) void newDraft().then(setDraft);
  }, [data, draft]);

  const busy = Boolean(data?.working.length);
  useEffect(() => {
    const every = setInterval(() => { if (!document.hidden) void reload(); }, busy ? BUSY : IDLE);
    return () => clearInterval(every);
  }, [busy, reload]);

  const working = data?.working.slice(0, WORKING) ?? [];
  const later = data?.later.slice(0, LATER) ?? [];
  const needs = data?.needs.slice(0, SHOWN - working.length - later.length) ?? [];
  const more = (data?.needs.length ?? 0) - needs.length;

  return (
    <>
      <Bar crumb={<span className="bar-title">Front door</span>} />
      <div className={`front-door scroll ${stylex.props(s.scroll).className}`}>
        <div {...stylex.props(s.home)}>
          <h1 {...stylex.props(s.moment)}>{moment(new Date())}</h1>
          <div {...stylex.props(s.composer)}>{session && <Talk key={session} id={session} />}</div>
          <Group label="Needs you" shown={needs.length}>
            {needs.map((r) => <Work key={r.session} row={r} />)}
            {more > 0 && (
              <li><Entry at="more" to="/inbox" read><span {...stylex.props(s.more)}>{more} more in the Inbox</span></Entry></li>
            )}
          </Group>
          <Group label="Working" shown={working.length}>{working.map((r) => <Work key={r.session} row={r} />)}</Group>
          <Group label="Later" shown={later.length}>{later.map((j) => <Later key={j.name} job={j} />)}</Group>
          {error && !data && <p className="muted list-empty">{error}</p>}
        </div>
      </div>
    </>
  );
});

const Talk = observer(function Talk({ id }: { id: string }) {
  const chat = useLive(id, false, true)!;
  useEffect(() => {
    if (chat.loaded && !chat.items.length && !phone.matches) focusComposer();
  }, [chat, chat.loaded]);
  return <Composer s={chat} mates={null} steps={[]} live={chat.working} front={AGENT} sent={() => openSession(chat.id, null, !phone.matches)} />;
});

function Group({ label, shown, children }: { label: string; shown: number; children: ReactNode }) {
  if (!shown) return null;
  return (
    <section>
      <h2 {...stylex.props(s.label)}>{label}</h2>
      <ul {...stylex.props(s.list)}>{children}</ul>
    </section>
  );
}

const Entry = observer(function Entry({ at, to, read, children }: { at: string; to: string; read?: boolean; children: ReactNode }) {
  return (
    <Go className={`item inbox-row${read ? " read" : ""}${ui.focused === at ? " focus" : ""}`} to={to} data-key={at}
      onMouseMove={() => { if (ui.focused !== at) ui.focus(at, true); }}>
      {children}
    </Go>
  );
});

function Mark({ issue, agent }: { issue: IssueRef | null; agent: string | null }) {
  if (issue) return <span className="avatar status"><StateIcon state={issue.state} /></span>;
  if (agent) return <span className="avatar agent" aria-label={agent}>{agent.slice(0, 1).toUpperCase()}</span>;
  return <span className="avatar" aria-label="Chat">{GLYPH.chat}</span>;
}

function Lines({ title, from, says, when: at }: { title: string; from?: string | null; says: string; when: string }) {
  return (
    <span className="lines">
      <span className="line"><span className="dot" aria-label="Unread" /><span className="title">{title}</span></span>
      <span className="line sub">{from && <span className="from">{from}</span>}<span className="says">{says}</span><span className="age">{at}</span></span>
    </span>
  );
}

function Work({ row }: { row: Row }) {
  return (
    <li>
      <Entry at={row.session} to={row.url} read={row.need === "working" || row.need === "approve"}>
        <Mark issue={row.issue} agent={row.agent} />
        <Lines title={row.title || "Untitled"} from={row.lead && `with ${row.lead}`} says={row.need === "approve" ? "To approve" : row.line}
          when={row.at === null ? "" : age(row.at)} />
      </Entry>
    </li>
  );
}

function Later({ job }: { job: Job }) {
  return (
    <li>
      <Entry at={`job:${job.name}`} to={job.url} read>
        <span className="avatar">{GLYPH.clock}</span>
        <Lines title={job.line} says={[job.issue?.id ?? job.agent, job.repeats ? "repeats" : ""].filter(Boolean).join(", ")}
          when={job.next === null ? "Not sent" : when(job.next)} />
      </Entry>
    </li>
  );
}

const s = stylex.create({
  scroll: { display: "flex", flexDirection: "column", minHeight: 0 },
  home: {
    display: "flex",
    flexDirection: "column",
    flexShrink: 0,
    gap: space["--space-8"],
    width: "100%",
    marginBlock: "auto",
    paddingBlock: space["--space-24"],
    boxSizing: "border-box",
    alignItems: "stretch",
  },
  moment: {
    margin: 0,
    marginBlockEnd: space["--space-12"],
    textAlign: "center",
    fontFamily: type["--font-title"],
    fontSize: type["--font-size-2xl"],
    fontWeight: type["--weight-medium"],
    color: color["--text-2"],
  },
  composer: { display: "flex", flexDirection: "column" },
  label: {
    width: "min(var(--column), calc(100% - 48px))",
    marginBlock: `${space["--space-8"]} ${space["--space-4"]}`,
    marginInline: "auto",
    paddingInline: space["--space-8"],
    boxSizing: "border-box",
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    color: color["--text-3"],
  },
  list: {
    width: "min(calc(var(--column) + 20px), calc(100% - 28px))",
    marginBlock: 0,
    marginInline: "auto",
    padding: 0,
    listStyle: "none",
  },
  more: { flex: 1, paddingBlock: space["--space-10"], textAlign: "center", fontSize: type["--font-size-xs"], color: color["--text-3"] },
});
