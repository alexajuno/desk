// The bar along the window's bottom, as VS Code's status bar (1 Nov: "a bottom status bar like vs code"): the Help
// menu's ? at its left end, where Linear keeps its Help button ("A. proceed", the user, 2 Nov, on two mockups, over the
// bar under the page only, which hid the ? with the sidebar), and at its right end, the extensions' status bar items
// (store/extensions.ts), as VS Code's extensions put theirs: pool's room, seat's live profile and its numbers. Each
// item is one chip, its name then its text ("for each integration, there should be a single component and just statuses
// in it", the user, 15 Nov), and one with a command is a button that runs it, with no drop-down icon, which made the
// numbers look like the choice ("there is no dropdown right?", the user, 15 Nov). The server sends the items as they
// change. A phone has no bar (phone.css): its model menu lists the items (sessions/models.ts).
import { observer } from "mobx-react-lite";
import { Fragment, type CSSProperties } from "react";
import { Ring } from "../sessions/Dock";
import { extensions, runCommand, statuses, type BarItem } from "../store/extensions";
import { HelpButton } from "./help";
import { dotOf, enterSessions, leaveSessions, needing, openSessions } from "./sessionList";

export const StatusBar = observer(function StatusBar() {
  const left = extensions.bar.filter((i) => i.left), right = extensions.bar.filter((i) => !i.left);
  return (
    <div className="status-bar">
      <HelpButton />
      {left.map((i) => <Item key={i.id} i={i} />)}
      <span className="status-gap" />
      <Sessions />
      {right.map((i) => <Item key={i.id} i={i} />)}
    </div>
  );
});

const hanging = (i: number, n: number) => ({ "--hang": n > 1 ? Math.sqrt(Math.max(0, 1 - (2 * i / (n - 1) - 1) ** 2)).toFixed(3) : 0.6 }) as CSSProperties;

const Sessions = observer(function Sessions() {
  const list = needing();
  return (
    <button className="status-item sessions-open" type="button" onClick={(e) => openSessions(e.currentTarget)}
      onMouseEnter={(e) => enterSessions(e.currentTarget)} onMouseLeave={leaveSessions}>
      <span className="name">Sessions</span>
      {list.length > 0 && <span className="session-dots">{list.map((s, i) => <i key={s.session} className={`live-dot ${dotOf(s.need)}`} style={hanging(i, list.length)} />)}</span>}
    </button>
  );
});

function Item({ i }: { i: BarItem }) {
  const inside = <>{i.name && <span className="name">{i.name}</span>}{statuses(i.text).map((t, n) => <Status key={n} text={t} tone={i.tone} />)}</>;
  return i.command
    ? <button className="status-item" type="button" title={i.tooltip ?? undefined} onClick={() => void runCommand(i.command!)}>{inside}</button>
    : <span className="status-item" title={i.tooltip ?? undefined}>{inside}</span>;
}

// A status as VS Code draws an item's text, $(name) an icon in it, of which desk has one, $(ring-<percent>), a ring of
// what is used; the words before an icon are its word, drawn grey, as "Week" before its ring.
function Status({ text, tone }: { text: string; tone: BarItem["tone"] }) {
  const parts = text.split(/(\$\([\w-]+\))/), icon = parts.findIndex((p) => p.startsWith("$("));
  return (
    <span className={tone ? `tone-${tone}` : undefined}>
      {parts.map((part, n) => {
        const ring = /^\$\(ring-(\d+)\)$/.exec(part);
        if (ring) return <Ring key={n} percent={Number(ring[1])} />;
        if (part.startsWith("$(") || !part.trim()) return null;
        return n < icon ? <span key={n} className="word">{part.trim()}</span> : <Fragment key={n}>{part.trim()}</Fragment>;
      })}
    </span>
  );
}
