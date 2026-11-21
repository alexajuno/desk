// Where a session's chat stands (the plan of "Chat in the center, the issue on the side"): whatever you work on takes
// the middle of the screen. An issue with a chat opens as that chat, alone in the middle
// ("all could be on a single screen", the user, 28 Oct: the plan of "Chat, plan and issue on one screen", which took
// the sheet over the chat away). Any other page takes the middle, and the chat you left waits as a pill at the bottom
// right.
//
//   issue page, no chat ── Plan · Start · I ──▶ chat
//
// The chat you left is remembered in this browser.
//
// An issue's chat has tabs, icons at its head's right with a key each: the chat, its issue's steps, its Changes, each
// step's diff, and the issue itself, one at a time in the chat's place (sessions/Half.tsx). They took the place of a right
// half beside the chat, and of the issue's details dropped open under its head: "tab switching between chat and steps
// and changes and i also wanna move issue detail there to be a tab", "a single header bar is enough already" (the user,
// 17 Nov). Which tab each chat shows is remembered in this browser.
import { action, computed, makeObservable, observable } from "mobx";

export type Layout = "page" | "chat";
// A tab of an issue's chat other than the chat itself: its Progress (issues/Progress.tsx), its changes, each step's diff
// (sessions/Changes.tsx), or the issue's page (issues/IssueView.tsx).
export type Tab = "steps" | "changes" | "issue";

const saved = (() => {
  try {
    return JSON.parse(localStorage.dock ?? "{}") as { session?: string; pill?: boolean; tabs?: Record<string, Tab>; stepsShown?: string[] };
  } catch {
    return {};
  }
})();

class Dock {
  session: string | null = saved.session ?? null; // the chat in the middle, or the one you left
  center = false; // a chat holds the middle now
  pill = saved.pill ?? false; // the chat you left, at the bottom right
  tabs: Record<string, Tab> = saved.tabs ?? {}; // the chats on a tab other than the chat, and which
  picked: Record<string, { title: string | null; on: string | null }> = {}; // the row you opened or closed in each chat's list, and the step being worked on then
  private stepsShown: string[] = saved.stepsShown ?? []; // the step sends that opened their row in the chat's steps

  constructor() {
    makeObservable(this, {
      session: observable, center: observable, pill: observable, tabs: observable,
      picked: observable, pickRow: action, layout: computed, arrange: action, dismiss: action, setTab: action,
      showStep: action,
    });
  }

  private save() {
    localStorage.dock = JSON.stringify({ session: this.session, pill: this.pill, tabs: this.tabs, stepsShown: this.stepsShown });
  }

  get layout(): Layout {
    return this.center ? "chat" : "page";
  }

  // What the page now on screen asks for: its chat in the middle, or none.
  arrange(session: string | null) {
    if (session) {
      this.session = session;
      this.pill = true;
    }
    this.center = Boolean(session);
    this.save();
  }

  // The layout arrange would give, so that only a change of layout gets its move (Dock.tsx, move).
  layoutAfter(session: string | null): Layout {
    return session ? "chat" : "page";
  }

  // The tab the chat shows, null for the chat itself. The 20 chats changed last keep theirs.
  setTab(session: string, tab: Tab | null) {
    const { [session]: _, ...rest } = this.tabs;
    this.tabs = Object.fromEntries([...Object.entries(rest), ...(tab ? [[session, tab]] : [])].slice(-20));
    this.save();
  }

  // The row open in the chat's list: the step being worked on (now), until you open or close one, or a step is sent, which
  // holds until the work moves on to another step that holds something, so that a step ticked as the turn ends stays open
  // to read ("click into a step shows the diagram, but there is no button back", the user, 5 Nov).
  rowOpen(session: string, now: string | null): string | null {
    const picked = this.picked[session];
    return picked && (picked.on === now || !now) ? picked.title : now;
  }

  pickRow(session: string, title: string | null, now: string | null) {
    this.picked = { ...this.picked, [session]: { title, on: now } };
  }

  // A step sent in the chat (at, its place there), which its row in the steps opens on, once for each send.
  showStep(session: string, at: string, title: string, now: string | null) {
    if (this.once(`${session} ${at}`)) this.pickRow(session, title, now);
  }

  // Whether this is the first time for key: the 50 last are kept.
  private once(key: string): boolean {
    if (this.stepsShown.includes(key)) return false;
    this.stepsShown = [...this.stepsShown, key].slice(-50);
    this.save();
    return true;
  }

  // × on the pill: the chat you left stops waiting there.
  dismiss() {
    this.pill = false;
    this.save();
  }
}

export const dock = new Dock();
