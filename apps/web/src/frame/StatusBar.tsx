// The bar along the window's bottom, as VS Code's status bar (1 Nov: "a bottom status bar like vs code"): the Help
// menu's ? at its left end, where Linear keeps its Help button ("A. proceed", the user, 2 Nov, on two mockups, over the
// bar under the page only, which hid the ? with the sidebar), and what holds for the whole account rather than one
// chat, at its right end, one item per integration, each its name and then its statuses ("for each integration, there
// should be a single component and just statuses in it", the user, 15 Nov): pool's, a dot for each session it holds and
// the room for more (pool.ts; "less wordings and more visual indicator", the user, 15 Nov), then seat's, its live profile by name and that profile's own numbers, each after its grey word, a plan's
// 5-hour and Week or api's credits left ("A", the user, 2 Nov, on three mockups, over every profile's numbers and one
// number each). seat's item opens the profiles, each with its numbers, to make one live, and Auto switch, seat's own
// switching; pool's opens every Claude Code session on the machine (poolSessions.tsx). Neither has a drop-down icon,
// which made the numbers look like the choice ("there is no dropdown right?", the user, 15 Nov). desk asks the server for
// seat's numbers each minute while the page is shown, and the server reads seat at most each half minute (seat.ts
// there); pool's every 15 s, so that its dots follow the turns. A phone has no bar (phone.css): its
// model menu shows the live profile and pool's room (sessions/models.ts).
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { Gauge } from "../sessions/Dock";
import { openMenu, toggled, type MenuItem } from "../ui/menu";
import { HelpButton } from "./help";
import { pools, room, type Dot, type Pool } from "./pool";
import { openSessions } from "./poolSessions";
import { dollars, meters, seats, type Profile, type Window } from "./seat";

export const StatusBar = observer(function StatusBar() {
  useEffect(() => {
    const shown = () => document.visibilityState === "visible";
    const load = () => void (shown() && Promise.all([seats.load(), pools.load()]));
    load();
    const every = setInterval(() => shown() && void seats.load(), 60_000), often = setInterval(() => shown() && void pools.load(), 15_000);
    document.addEventListener("visibilitychange", load);
    return () => {
      clearInterval(every);
      clearInterval(often);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);
  const live = seats.seat?.profiles.find((p) => p.active);
  return (
    <div className="status-bar">
      <HelpButton />
      {pools.pool && (
        <button className="status-item" type="button" title="Every Claude Code session on this machine" onClick={(e) => void openSessions(e.currentTarget)}>
          <span className="name">Pool</span>
          {pools.old ? <NoReading at={pools.at} /> : <Room p={pools.pool} />}
        </button>
      )}
      {live && (
        <button className="status-item" type="button" title="Switch profile" onClick={(e) => openProfiles(e.currentTarget)}>
          <span className="name">{live.name}</span>
          <Numbers p={live} />
        </button>
      )}
    </div>
  );
});

// pool's statuses: a dot for each session it holds, as its chat's dot, working first, then each one in its line as a
// ring; then the room, amber while a session waits for it and red while the brake is on.
const ORDER: Dot[] = ["working", "asks", "idle", "other", "waiting"];
const SAID: Record<Dot, string> = { working: "working", asks: "waiting for you", idle: "idle", other: "not desk’s", waiting: "waiting for room" };

function Room({ p }: { p: Pool }) {
  const r = room(p), dots = ORDER.flatMap((d) => Array.from({ length: p.dots[d] }, () => d));
  const said = ORDER.filter((d) => p.dots[d]).map((d) => `${p.dots[d]} ${SAID[d]}`).join(" · ");
  return (
    <>
      {dots.length > 0 && <span className="pool-dots" title={said}>{dots.map((d, i) => <i key={i} className={`live-dot ${d}`} />)}</span>}
      <span className={`pool-room ${r.tone}`} title={r.about}>{r.text}</span>
    </>
  );
}

// Reads have failed for a while, so the last numbers are no longer true: say so, with when they were last read.
function NoReading({ at }: { at: number }) {
  const time = new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return <span title={`Pool · not answering since ${time}; the last numbers are too old to show`}>no reading</span>;
}

// A profile's own numbers, each a ring after its grey word.
function Numbers({ p }: { p: Profile }) {
  return <>{meters(p).map((m) => <Gauge key={m.word} word={m.word} percent={m.percent} text={m.text} title={`${m.word} · ${m.about}`} />)}</>;
}

// The same numbers in a line, for a profile's row in the menu: "5-hour 67% · Week 59%", "$64 of $100 left", leaving
// out any seat has no number for, as the bar does.
function summary(p: Profile): string {
  if (p.kind === "api") {
    const c = p.credits;
    return !c ? "" : c.out ? "Credits out" : `${dollars(c.budget - c.spent)} of ${dollars(c.budget)} left`;
  }
  const limit = (word: string, w: Window | null) => (w ? [`${word} ${w.percent}%`] : []);
  return [...limit("5-hour", p.five_hour), ...limit("Week", p.week)].join(" · ");
}

// The profiles, the live one ticked, each picked to make it live; then Auto switch, once seat says whether it is on.
// The items are read again after its box is ticked, so they come from the store, not from what the bar drew.
function openProfiles(anchor: HTMLElement) {
  if (toggled(anchor)) return;
  openMenu({
    anchor, className: "profiles",
    items: () => {
      const seat = seats.seat;
      if (!seat) return [];
      const items: MenuItem[] = seat.profiles.map((p) => ({
        label: p.name, hint: summary(p) || undefined, current: p.active, group: 0, heading: "Profile",
        run: () => p.active || seats.use(p.name),
      }));
      const auto = seat.auto;
      if (auto !== null) {
        const flip = () => seats.setAuto(!auto);
        items.push({ label: "Auto switch", hint: "seat picks when one is full", group: 1, checked: auto, run: flip, toggle: flip });
      }
      return items;
    },
  });
}
