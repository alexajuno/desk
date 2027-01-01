// What this browser remembers of the chats: the one you left, which waits as a pill at the bottom right of a page that
// is no chat, and which tab each shows. A chat has tabs, icons at its head's right with a key each: the chat, and its
// Changes once it has changed code, one at a time in the chat's place (sessions/Half.tsx): "a single header bar is
// enough already" (the user, 17 Nov).
import { action, makeObservable, observable } from "mobx";

// A tab of a chat other than the chat itself: its changes, each step's diff (sessions/Changes.tsx).
export type Tab = "changes";

// Off for now: a chat shows no tabs, and its Changes is out of reach, until this is true again ("we will temporarily
// disable those tabs in a session", the user, 1 Jan).
export const TABS_ON: boolean = false;

const saved = (() => {
  try {
    return JSON.parse(localStorage.dock ?? "{}") as { session?: string; pill?: boolean; tabs?: Record<string, Tab> };
  } catch {
    return {};
  }
})();

class Dock {
  session: string | null = saved.session ?? null; // the chat open, or the one you left
  pill = saved.pill ?? false; // the chat you left, at the bottom right
  // the chats on a tab other than the chat, and which; "issue" was one until 31 Dec
  tabs: Record<string, Tab> = TABS_ON ? Object.fromEntries(Object.entries(saved.tabs ?? {}).filter(([, tab]) => tab === "changes")) : {};

  constructor() {
    makeObservable(this, {
      session: observable, pill: observable, tabs: observable, visit: action, dismiss: action, setTab: action,
    });
  }

  private save() {
    localStorage.dock = JSON.stringify({ session: this.session, pill: this.pill, tabs: this.tabs });
  }

  // The chat opened: the one you left, once you go to a page that is none.
  visit(session: string) {
    this.session = session;
    this.pill = true;
    this.save();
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
