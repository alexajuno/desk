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
// A chat's Changes, once it has changed code, takes the chat's place on its tab (sessions/Half.tsx): "tab switching
// between chat and steps and changes", "a single header bar is enough already" (the user, 17 Nov). Which tab each chat
// shows is remembered in this browser.
import { action, computed, makeObservable, observable } from "mobx";

export type Layout = "page" | "chat";
// A chat's tab other than the chat itself: its changes, each step's diff (sessions/Changes.tsx).
export type Tab = "changes";

const saved = (() => {
  try {
    return JSON.parse(localStorage.dock ?? "{}") as { session?: string; pill?: boolean; tabs?: Record<string, Tab> };
  } catch {
    return {};
  }
})();

class Dock {
  session: string | null = saved.session ?? null; // the chat in the middle, or the one you left
  center = false; // a chat holds the middle now
  pill = saved.pill ?? false; // the chat you left, at the bottom right
  tabs: Record<string, Tab> = Object.fromEntries(Object.entries(saved.tabs ?? {}).filter(([, tab]) => tab === "changes")); // the chats on a tab other than the chat, and which

  constructor() {
    makeObservable(this, {
      session: observable, center: observable, pill: observable, tabs: observable,
      layout: computed, arrange: action, dismiss: action, setTab: action,
    });
  }

  private save() {
    localStorage.dock = JSON.stringify({ session: this.session, pill: this.pill, tabs: this.tabs });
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

  // × on the pill: the chat you left stops waiting there.
  dismiss() {
    this.pill = false;
    this.save();
  }
}

export const dock = new Dock();
