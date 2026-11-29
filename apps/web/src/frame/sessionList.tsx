// The sessions desk's host holds, which the window bar's Sessions item opens (StatusBar.tsx): "a lot of time i don't know
// what's going on" (the user, 29 Nov). They come with the frame, which desk sends as each turn starts and ends
// (store/frame.ts), so the list follows them with nothing read of its own. It shows those working, the idle ones behind
// Show idle, each a line with its chat's dot, its title and how long it has worked or been idle. A click opens its chat;
// its × ends the process, which its next message starts again. A closed row keeps its place, greyed, saying Closing…
// then Closed, until the list closes: dropped at once, the list shrank from its top, as it hangs from the bar, and slid
// the next row's × under the mouse (desk issue "Closing a session looks weird with pool integration", 16 Nov).
import { observer } from "mobx-react-lite";
import { useEffect, useLayoutEffect, useState } from "react";
import { postJson, reason } from "../api/http";
import { CROSS } from "../lists/parts";
import { openSession } from "../sessions/Dock";
import { frame, type OpenSession } from "../store/frame";
import { closeMenu, openMenu, toggled } from "../ui/menu";
import { toast } from "../ui/toast";

const TICK = 15_000; // ms between redraws of the ages while the list is open

// Working first, the longest at it first; then idle, the last to stop first.
export function ordered(list: OpenSession[]): OpenSession[] {
  const at = (s: OpenSession) => s.since ?? 0;
  return [...list.filter((s) => s.working).sort((a, b) => at(a) - at(b)), ...list.filter((s) => !s.working).sort((a, b) => at(b) - at(a))];
}

export function openSessions(anchor: HTMLElement) {
  if (toggled(anchor)) return;
  openMenu({ anchor, className: "session-list", items: () => [], render: () => <List /> });
}

type Phase = "closing" | "closed";
interface Row { s: OpenSession; phase?: Phase }
interface Gone { s: OpenSession; phase: Phase; at: number } // at: its place in the list when it was closed

const List = observer(function List() {
  const [idle, setIdle] = useState(false);
  const [gone, setGone] = useState<ReadonlyMap<string, Gone>>(new Map()); // by session
  const [, tick] = useState(0);
  useEffect(() => {
    const every = setInterval(() => tick((n) => n + 1), TICK);
    return () => clearInterval(every);
  }, []);
  const all = ordered(frame.data?.sessions ?? []).filter((s) => !gone.has(s.session));
  const shown = all.filter((s) => idle || s.working), resting = all.filter((s) => !s.working).length;
  const rows: Row[] = shown.map((s) => ({ s }));
  for (const g of [...gone.values()].sort((a, b) => a.at - b.at)) rows.splice(Math.min(g.at, rows.length), 0, { s: g.s, phase: g.phase });
  // The menu places itself as it opens and on a resize (ui/menu.tsx): a list that grew or shrank is placed again.
  useLayoutEffect(() => void dispatchEvent(new Event("resize")), [rows.length, idle]);
  // desk answers once the process has ended, which takes a few seconds (the server's hosted.ts, close).
  const close = async (s: OpenSession) => {
    const at = shown.indexOf(s);
    const mark = (phase: Phase | null) => setGone((g) => {
      const next = new Map(g);
      if (phase) next.set(s.session, { s, phase, at: g.get(s.session)?.at ?? at });
      else next.delete(s.session);
      return next;
    });
    mark("closing");
    const res = await postJson(`/api/sessions/${encodeURIComponent(s.session)}/close`);
    if (!res.ok) {
      mark(null);
      toast(await reason(res));
      return;
    }
    mark("closed");
  };
  return (
    <ul>
      {rows.map((r) => <Line key={r.s.session} row={r} close={close} />)}
      {!rows.length && <li className="empty">{resting ? "Nothing working" : "No sessions open"}</li>}
      {resting > 0 && (
        <li className="session-more" onClick={() => setIdle(!idle)}>{idle ? "Hide idle" : `Show ${resting} idle`}</li>
      )}
    </ul>
  );
});

function Line({ row, close }: { row: Row; close: (s: OpenSession) => void }) {
  const { s, phase } = row;
  const open = () => {
    closeMenu();
    openSession(s.session, s.issue);
  };
  return (
    <li className={`session-row${phase ? " gone" : ""}`} onClick={open} title={phase ? "Closed: its next message starts it again" : "Open its chat"}>
      <i className={`live-dot ${phase ? "closed" : s.working ? "working" : "idle"}`} />
      <span className="name">{s.title || "Untitled"}</span>
      <span className="session-age">{phase === "closing" ? "Closing…" : phase === "closed" ? "Closed" : s.since === null ? "" : age(s.since)}</span>
      {!phase && (
        <button className="session-close" type="button" title="Close its process; its next message starts it again"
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
