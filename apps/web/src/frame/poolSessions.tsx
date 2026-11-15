// Every Claude Code session on the machine, which the window bar's Pool item opens (StatusBar.tsx): "there are running
// sessions that i don't even know it's running" (the user, 15 Nov). The server reads them from pool's GET /sessions
// (poolstatus.ts there), desk's own by their chat's title and the rest by where they run and their command, and the
// line with why each waits. The list opens whole, once read, and is read again every few seconds while it is open.
// A click on one of desk's opens its chat; Close ends one desk's host holds, which its next message starts again.
import { useEffect, useLayoutEffect, useState } from "react";
import { postJson, reason } from "../api/http";
import { openSession } from "../sessions/Dock";
import { closeMenu, openMenu, toggled } from "../ui/menu";
import { toast } from "../ui/toast";

interface Session {
  pid: number | null;
  title: string;
  session: string | null; // the desk chat's session
  closable: boolean;
  labels: Record<string, string>;
  memory: number; // GB
  started: number; // seconds since the epoch
  where: string | null; // the systemd unit it runs in
  command: string | null;
  why?: string | null; // why it waits, in the line
}

interface Sessions {
  running: Session[];
  waiting: Session[];
}

const EVERY = 5_000; // ms between reads while the list is open, as pool's own looks

const read = async (): Promise<Sessions | null> => {
  const res = await fetch("/api/pool/sessions").catch(() => null);
  return res?.ok ? ((await res.json().catch(() => null)) as Sessions | null) : null;
};

// Opens the list once it is read, so it draws whole under the bar rather than growing in place.
export async function openSessions(anchor: HTMLElement) {
  if (toggled(anchor)) return;
  const first = await read();
  openMenu({ anchor, className: "pool-sessions", items: () => [], render: () => <List first={first} /> });
}

function List({ first }: { first: Sessions | null }) {
  const [now, setNow] = useState(first);
  useEffect(() => {
    const every = setInterval(() => void read().then(setNow), EVERY);
    return () => clearInterval(every);
  }, []);
  // The menu places itself as it opens and on a resize (ui/menu.tsx): a list that grew or shrank is placed again.
  useLayoutEffect(() => void dispatchEvent(new Event("resize")), [now]);
  if (!now) return <ul><li className="empty">Pool isn’t answering</li></ul>;
  // desk answers once the process has ended, which takes a few seconds (the server's hosted.ts, close).
  const close = async (s: Session): Promise<boolean> => {
    const res = await postJson(`/api/pool/sessions/${encodeURIComponent(s.session!)}/close`);
    if (!res.ok) {
      toast(await reason(res));
      return false;
    }
    toast(`Closed “${s.title}”: its next message starts it again`);
    setNow(await read());
    return true;
  };
  return (
    <ul>
      <li className="heading">Running<span>{now.running.length}</span></li>
      {now.running.map((s, i) => <Row key={`r${s.pid ?? i}`} s={s} close={close} />)}
      {now.running.length === 0 && <li className="empty">No Claude Code runs</li>}
      {now.waiting.length > 0 && <li className="heading">Waiting<span>{now.waiting.length}</span></li>}
      {now.waiting.map((s, i) => <Row key={`w${i}`} s={s} close={close} />)}
    </ul>
  );
}

// A session: desk's by its chat's title over its labels, a process the pool leased for someone else by its kind over
// its labels, and one nobody leased by where it runs over its command, whole in its tooltip; one in line over why it
// waits. Its memory and age at the right, and Close on one desk's host holds.
function Row({ s, close }: { s: Session; close: (s: Session) => Promise<boolean> }) {
  const [closing, setClosing] = useState(false);
  const labels = Object.entries(s.labels).filter(([k]) => k !== "chat"); // the session's id, which the title names
  const unleased = !s.session && !labels.length;
  const open = () => {
    if (!s.session) return;
    closeMenu();
    openSession(s.session);
  };
  return (
    <li className={`pool-session${s.session ? "" : " outside"}`} onClick={open}
      title={s.session ? "Open its chat" : [s.where, s.command].filter(Boolean).join("\n")}>
      <span className="name">
        {unleased ? s.where ?? s.title : s.title}
        {s.why !== undefined ? <small>{s.why ?? "in line"}</small>
          : labels.length ? <small className="pills">{labels.map(([k, v]) => <span key={k} className="pool-label">{k}={v}</span>)}</small>
          : <small>{s.command}</small>}
      </span>
      {s.why === undefined && <span className="shortcut">{s.memory.toFixed(1)} GB</span>}
      <span className="shortcut age">{age(s.started)}</span>
      {s.closable && (
        <button className="ghost small" type="button" title="Close its process; its next message starts it again" disabled={closing}
          onClick={(e) => { e.stopPropagation(); setClosing(true); void close(s).then((closed) => closed || setClosing(false)); }}>
          {closing ? "Closing…" : "Close"}
        </button>
      )}
    </li>
  );
}

// How long ago, in the list's few words: 40 s, 12 min, 3 h, 2 d.
function age(started: number): string {
  const s = Math.max(0, Date.now() / 1000 - started);
  return s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} d`;
}
