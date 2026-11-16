// Every Claude Code session on the machine, which the window bar's Pool item opens (StatusBar.tsx): "there are running
// sessions that i don't even know it's running" (the user, 15 Nov). The server reads them from pool's GET /sessions
// (poolstatus.ts there), desk's own by their chat's title and where each stands, the rest by where they run. The user
// picked its look on mockup 3 (15 Nov): "less wordings and more visual indicator". So the room heads it, then the
// sessions grouped, those waiting for room first, each a line with its chat's dot, its title, how long it has been idle
// and its memory, and the why in tooltips. The list opens whole, once read, and is read again every few seconds while
// it is open. A click on one of desk's opens its chat; its × ends one desk's host holds, which its next message starts
// again. A closed row keeps its place, greyed, saying Closing… then Closed, until the list closes: dropped at once, the
// list shrank from its top, as it hangs from the bar, and slid the next session's × under the mouse (desk issue
// "Closing a session looks weird with pool integration", 16 Nov).
import { observer } from "mobx-react-lite";
import { useEffect, useLayoutEffect, useState } from "react";
import { postJson, reason } from "../api/http";
import { openSession } from "../sessions/Dock";
import { CROSS } from "../lists/parts";
import { closeMenu, openMenu, toggled } from "../ui/menu";
import { toast } from "../ui/toast";
import { pools, room } from "./pool";

interface Session {
  pid: number | null;
  title: string;
  session: string | null; // the desk chat's session
  closable: boolean;
  leased: boolean; // pool gave it a lease; one without runs outside the pool
  labels: Record<string, string>;
  memory: number; // GB
  started: number; // seconds since the epoch; in the line, when it asked
  state: "working" | "asks" | "idle" | null; // null: not desk's, so its turns are not seen
  since: number | null; // when its last turn ended, in seconds
  where: string | null; // the systemd unit it runs in
  command: string | null;
  needs?: number; // GB, in the line: what its kind costs
  why?: string | null; // in the line: pool's reason
}

interface Check {
  repo: string;
  pod: number;
  worktree: string;
  started: number;
  memory: number; // GB
}

interface Sessions {
  running: Session[];
  waiting: Session[];
  checks: Check[];
}

const EVERY = 5_000; // ms between reads while the list is open, as pool's own looks

const read = async (): Promise<Sessions | null> => {
  const [res] = await Promise.all([fetch("/api/pool/sessions").catch(() => null), pools.load()]);
  return res?.ok ? ((await res.json().catch(() => null)) as Sessions | null) : null;
};

// Opens the list once it is read, so it draws whole under the bar rather than growing in place.
export async function openSessions(anchor: HTMLElement) {
  if (toggled(anchor)) return;
  const first = await read();
  openMenu({ anchor, className: "pool-sessions", items: () => [], render: () => <List first={first} /> });
}

type Phase = "closing" | "closed";
interface Gone { s: Session; phase: Phase; at: number } // at: its place in its group when it was closed

const List = observer(function List({ first }: { first: Sessions | null }) {
  const [now, setNow] = useState(first);
  const [gone, setGone] = useState<ReadonlyMap<string, Gone>>(new Map()); // by session
  useEffect(() => {
    const every = setInterval(() => void read().then(setNow), EVERY);
    return () => clearInterval(every);
  }, []);
  // The menu places itself as it opens and on a resize (ui/menu.tsx): a list that grew or shrank is placed again.
  useLayoutEffect(() => void dispatchEvent(new Event("resize")), [now]);
  if (!now) return <ul><li className="empty">Pool isn’t answering</li></ul>;
  // An agent's chat carries desk's agent label (secretary, journal...); every other is a chat or an issue's, which the
  // user talks to, whatever its kind: an issue's chat resumed on the issue is kind=issue.
  const isAgent = (s: Session) => Boolean(s.labels.agent);
  // desk answers once the process has ended, which takes a few seconds (the server's hosted.ts, close).
  const close = async (s: Session) => {
    const id = s.session!, group = now.running.filter((x) => x.leased && isAgent(x) === isAgent(s));
    const mark = (phase: Phase | null) => setGone((g) => {
      const next = new Map(g);
      if (phase) next.set(id, { s, phase, at: g.get(id)?.at ?? group.indexOf(s) });
      else next.delete(id);
      return next;
    });
    mark("closing");
    const res = await postJson(`/api/pool/sessions/${encodeURIComponent(id)}/close`);
    if (!res.ok) {
      mark(null);
      toast(await reason(res));
      return;
    }
    mark("closed");
    setNow(await read());
  };
  // A closed session's process may still be listed a moment, its lease given back: shown once, as its closed row.
  const dying = new Set([...gone.values()].flatMap((g) => (g.s.pid === null ? [] : [g.s.pid])));
  const running = now.running.filter((s) => !(s.session && gone.has(s.session)) && !(s.pid !== null && dying.has(s.pid)));
  const leased = running.filter((s) => s.leased);
  const keep = (list: Session[], agent: boolean): Row[] => {
    const rows: Row[] = list.map((s) => ({ s }));
    for (const g of [...gone.values()].filter((g) => isAgent(g.s) === agent).sort((a, b) => a.at - b.at))
      rows.splice(Math.min(g.at, rows.length), 0, { s: g.s, phase: g.phase });
    return rows;
  };
  const chats = keep(leased.filter((s) => !isAgent(s)), false), agents = keep(leased.filter(isAgent), true);
  // desk's own short helpers (gate.ts's spare, a one-shot `claude -p`) come and go in seconds, each a line of the same
  // unit, which flickered a second line in while a session closed: one line a unit, counted.
  const outside = merge(running.filter((s) => !s.leased));
  const p = pools.pool, r = p && room(p);
  return (
    <>
      {r && (
        <ul className="pool-room-head">
          <li className="pool-room-row" title={r.about}>
            <span className="name">Room</span>
            <span className={`pool-room ${r.tone}`}>{r.text}</span>
          </li>
        </ul>
      )}
      <ul>
        {now.waiting.length > 0 && <li className="heading waiting">Waiting<span>{now.waiting.length}</span></li>}
        {now.waiting.map((s, i) => <Line key={`w${i}`} row={{ s }} close={close} />)}
        <Group name="Chats" list={chats} close={close} />
        <Group name="Agents" list={agents} close={close} />
        {now.checks.length > 0 && <li className="heading">Checks<span>{now.checks.length}</span></li>}
        {now.checks.map((c) => (
          <li key={`${c.repo}${c.pod}`} className="pool-session outside" title={`Pod ${c.pod} checks ${c.worktree}`}>
            <i className="live-dot working" />
            <span className="name">{c.repo}<span className="dim"> · {c.worktree.split("/").pop()}</span></span>
            <span className="pool-gb">{c.memory.toFixed(1)} GB</span>
          </li>
        ))}
        <Group name="Outside pool" list={outside} close={close} />
        {now.running.length + now.waiting.length + now.checks.length === 0 && <li className="empty">No Claude Code runs</li>}
      </ul>
    </>
  );
});

interface Row { s: Session; phase?: Phase; count?: number }

// Rows of the same unit outside the pool as one, its memory summed and its count after its name.
function merge(list: Session[]): Row[] {
  const by = new Map<string, Row>();
  for (const s of list) {
    const key = s.where ?? `${s.pid}`, row = by.get(key);
    if (row) by.set(key, { s: { ...row.s, memory: row.s.memory + s.memory }, count: (row.count ?? 1) + 1 });
    else by.set(key, { s });
  }
  return [...by.values()];
}

function Group({ name, list, close }: { name: string; list: Row[]; close: (s: Session) => void }) {
  if (!list.length) return null;
  const live = list.filter((r) => !r.phase).reduce((n, r) => n + (r.count ?? 1), 0);
  return (
    <>
      <li className="heading">{name}<span>{live}</span></li>
      {list.map((r, i) => <Line key={r.s.session ?? r.s.where ?? `${r.s.pid ?? i}`} row={r} close={close} />)}
    </>
  );
}

// A session on one line: its chat's dot (a hollow one in the line or outside the pool), its title, how long it has been
// idle or has waited, and its memory, or in the line what it needs, in amber. Its labels, its command and pool's reason
// are in its tooltip; × on the row under the mouse ends one desk's host holds, and the row then says Closing… and Closed
// in place of its age, greyed, with a hollow dot.
function Line({ row, close }: { row: Row; close: (s: Session) => void }) {
  const { s, phase, count } = row;
  const waits = s.needs !== undefined;
  const dot = phase || waits ? (waits ? "waiting" : "outside") : !s.leased ? "outside" : s.state ?? "";
  const labels = Object.entries(s.labels).filter(([k]) => k !== "chat").map(([k, v]) => `${k}=${v}`).join(" · "); // chat: the session's id
  const tip = phase ? ["Closed: its next message starts it again", "Open its chat"] : waits ? [`Needs ${s.needs!.toFixed(1)} GB to start`, s.why]
    : s.session ? ["Open its chat", labels] : [s.where, count ? `${count} processes` : s.command, labels];
  const open = () => {
    if (!s.session) return;
    closeMenu();
    openSession(s.session);
  };
  return (
    <li className={`pool-session${s.session ? "" : " outside"}${phase ? " gone" : ""}`} onClick={open} title={tip.filter(Boolean).join("\n")}>
      <i className={`live-dot ${dot}`} />
      <span className="name">{s.leased ? s.title : s.where ?? s.title}{count && <span className="dim"> ×{count}</span>}</span>
      {phase ? <span className="pool-age">{phase === "closing" ? "Closing…" : "Closed"}</span>
        : (waits || s.state === "idle") && <span className="pool-age">{age(waits ? s.started : s.since ?? s.started)}</span>}
      <span className={`pool-gb${waits ? " needs" : ""}`}>{phase === "closed" ? "–" : `${(waits ? s.needs! : s.memory).toFixed(1)} GB`}</span>
      {s.closable && !phase && (
        <button className="pool-close" type="button" title="Close its process; its next message starts it again"
          onClick={(e) => { e.stopPropagation(); void close(s); }}>
          {CROSS}
        </button>
      )}
    </li>
  );
}

// How long ago, short: 40s, 12m, 3h, 2d.
function age(at: number): string {
  const s = Math.max(0, Date.now() / 1000 - at);
  return s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`;
}
