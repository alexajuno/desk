import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { usePage } from "../api/page";
import { Go } from "../app/nav";
import { Bar } from "../frame/Bar";
import { age, needing } from "../frame/sessionList";
import type { State } from "../lib/desk";
import { useFolded } from "../lists/parts";
import { ui } from "../store/ui";
import { GLYPH, StateIcon, TRIANGLE } from "../ui/icons";
import { IconButton } from "../ui/IconButton";
import { color, size, space, type } from "../ui/tokens.stylex";

type Need = "waiting" | "replied" | "approve" | "working" | "done" | "idle";
interface IssueRef { id: string; state: State }
interface Member { session: string; url: string; title: string; issue: IssueRef | null; need: Need; line: string; at: number | null }
interface Family { lead: Member; mates: Member[] }
interface Job { name: string; line: string; url: string; issue: IssueRef | null; agent: string | null; next: number | null; repeats: string | null }
interface BoardData { needs: Family[]; working: Family[]; done: Family[]; scheduled: Job[] }

const POLL = 3000;
const AGES = 15_000;
const URL = "/api/page/board";
const GROUPS = [["needs", "Needs you"], ["working", "Working"], ["scheduled", "Scheduled"], ["done", "Done today"]] as const;
const NEEDS: Need[] = ["waiting", "replied", "approve"];
const DOT: Record<Need, string> = { waiting: "asks", replied: "replied", approve: "replied", working: "working", done: "", idle: "" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

function when(at: number): string {
  const d = new Date(at * 1000);
  const days = Math.round((midnight(d) - midnight(new Date())) / 86_400_000);
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (days === 0) return time;
  if (days === 1) return `Tomorrow ${time}`;
  return days > 1 && days < 7 ? `${DAYS[d.getDay()]} ${time}` : `${MONTHS[d.getMonth()]} ${d.getDate()}, ${time}`;
}

export const BoardPage = observer(function BoardPage() {
  useEffect(() => { document.title = "Board · desk"; }, []);
  const { data, error, reload } = usePage<BoardData>(URL, needing().map((e) => `${e.session}:${e.need}`).join());
  const working = data ? [...data.needs, ...data.working].some((f) => [f.lead, ...f.mates].some((m) => m.need === "working")) : false;
  const [, tick] = useState(0);
  useEffect(() => {
    const every = setInterval(() => {
      if (document.hidden) return;
      if (working) void reload();
      else tick((n) => n + 1);
    }, working ? POLL : AGES);
    return () => clearInterval(every);
  }, [working, reload]);
  const { shut, toggle } = useFolded("/board", GROUPS.map(([value]) => value));
  const rowsOf = (value: (typeof GROUPS)[number][0]): ReactNode[] => {
    if (!data) return [];
    if (value === "scheduled") return data.scheduled.map((job) => <JobRow key={job.name} job={job} />);
    return data[value].flatMap((f) => [
      <Row key={f.lead.session} m={f.lead} />,
      ...f.mates.map((m) => <Row key={m.session} m={m} mate />),
    ]);
  };
  const countOf = (value: (typeof GROUPS)[number][0], rows: number): number => {
    if (!data || value === "scheduled" || value === "done") return rows;
    const members = data[value].flatMap((f) => [f.lead, ...f.mates]);
    return members.filter((m) => (value === "working" ? m.need === "working" : NEEDS.includes(m.need))).length;
  };
  const groups = GROUPS.map(([value, label]) => ({ value, label, rows: rowsOf(value) })).filter((g) => g.rows.length);
  return (
    <>
      <Bar crumb={<span className="bar-title">Board</span>} />
      <div className="scroll">
        <div className="page">
          <div className="issue-list">
            {groups.map((g) => {
              const folded = shut.includes(g.value);
              return (
                <Fragment key={g.value}>
                  <div className={`group${folded ? " collapsed" : ""}`} data-group={g.value}>
                    <IconButton size="xs" className="group-toggle" type="button" label="Collapse group" aria-expanded={!folded}
                      onClick={(e) => toggle(g.value, e.altKey, e.currentTarget)} icon={TRIANGLE} />
                    {g.label}<span className="count">{countOf(g.value, g.rows.length)}</span>
                  </div>
                  <ul className="tree">{g.rows}</ul>
                </Fragment>
              );
            })}
            {data && !groups.length && <p className="muted list-empty">Nothing is running and nothing waits for you.</p>}
            {error && !data && <p className="muted list-empty">{error}</p>}
          </div>
        </div>
      </div>
    </>
  );
});

const Line = observer(function Line({ at, to, mate, children }: { at: string; to: string; mate?: boolean; children: ReactNode }) {
  const p = stylex.props(s.row, mate && s.mate);
  return (
    <li>
      <Go className={`item${ui.focused === at ? " focus" : ""} ${p.className}`} style={p.style} to={to} data-key={at}
        onMouseMove={() => { if (ui.focused !== at) ui.focus(at, true); }}>
        {children}
      </Go>
    </li>
  );
});

function Row({ m, mate }: { m: Member; mate?: boolean }) {
  const fresh = m.need === "waiting" || m.need === "replied";
  return (
    <Line at={m.session} to={m.url} mate={mate}>
      <span {...stylex.props(s.mark)}>
        {m.issue ? <StateIcon state={m.issue.state} /> : <span className={`live-dot ${DOT[m.need]}`} />}
      </span>
      {!mate && <span {...stylex.props(s.id, !m.issue && s.blank)}>{m.issue?.id}</span>}
      <span {...stylex.props(s.title, fresh && s.fresh)}>{m.title || "Untitled"}</span>
      <span {...stylex.props(s.line, !m.line && s.blank, m.need === "waiting" && s.waiting)}>{m.line}</span>
      {m.need === "approve" && <span {...stylex.props(s.tag)}>To approve</span>}
      <span {...stylex.props(s.age)}>{m.at === null ? "" : age(m.at)}</span>
    </Line>
  );
}

function JobRow({ job }: { job: Job }) {
  return (
    <Line at={`job:${job.name}`} to={job.url}>
      <span {...stylex.props(s.mark, s.clock)}>{GLYPH.clock}</span>
      <span {...stylex.props(s.id, s.target)}>{job.issue?.id ?? job.agent}</span>
      <span {...stylex.props(s.title, s.message)} title={job.line}>{job.line}</span>
      {job.repeats && <span {...stylex.props(s.tag, s.quiet)} title={job.repeats}>Repeats</span>}
      <span {...stylex.props(s.age, job.next === null && s.waiting)}>{job.next === null ? "Not sent" : when(job.next)}</span>
    </Line>
  );
}

const PHONE = "@media (max-width: 640px)";

const s = stylex.create({
  row: {
    height: { default: size["--row"], [PHONE]: "auto" },
    flexWrap: { default: "nowrap", [PHONE]: "wrap" },
    rowGap: space["--space-4"],
    paddingBlock: { default: 0, [PHONE]: space["--space-10"] },
    paddingInlineStart: { default: space["--space-24"], [PHONE]: space["--space-12"] },
  },
  mate: { paddingInlineStart: { default: "50px", [PHONE]: "38px" } },
  mark: { display: "grid", placeItems: "center", flexShrink: 0, width: size["--icon-md"] },
  clock: { color: color["--text-3"] },
  id: {
    flexShrink: 0,
    width: { default: "76px", [PHONE]: "auto" },
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    fontSize: type["--font-size-xs"],
    color: color["--text-3"],
  },
  blank: { display: { default: null, [PHONE]: "none" } },
  title: {
    flexGrow: { default: 0, [PHONE]: 1 },
    flexShrink: 1,
    flexBasis: { default: "auto", [PHONE]: "0%" },
    minWidth: 0,
    maxWidth: { default: "40%", [PHONE]: "none" },
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    fontWeight: type["--weight-medium"],
  },
  target: { flexGrow: { default: 0, [PHONE]: 1 } },
  message: {
    order: { default: null, [PHONE]: 1 },
    flexGrow: 1,
    flexBasis: { default: "0%", [PHONE]: "100%" },
    boxSizing: "border-box",
    maxWidth: "none",
    paddingInlineStart: { default: 0, [PHONE]: "26px" },
  },
  fresh: { fontWeight: type["--weight-semibold"] },
  line: {
    order: { default: null, [PHONE]: 1 },
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: "0%", [PHONE]: "100%" },
    boxSizing: "border-box",
    minWidth: 0,
    paddingInlineStart: { default: 0, [PHONE]: "26px" },
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    color: color["--text-3"],
  },
  waiting: { color: color["--warning"] },
  tag: { flexShrink: 0, fontSize: type["--font-size-xs"], color: color["--accent-text"] },
  quiet: { color: color["--text-3"] },
  age: { flexShrink: 0, minWidth: "44px", textAlign: "right", whiteSpace: "nowrap", fontSize: type["--font-size-xs"], color: color["--text-3"] },
});
