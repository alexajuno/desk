import { makeAutoObservable, observable } from "mobx";
import type { State } from "../lib/rein";

// The rows rein syncs (the server's sync.ts and db.ts): every chat and Inbox row, each as its table holds it, less what
// the app is not sent. The app works out what it shows from these, as a list and its count from the same rows, so the
// two cannot disagree.

// A chat (the server's chats.ts): a session rein keeps, rein's own, an agent's or a bare one, with its status, labels and links.
export interface Chat {
  id: string;
  kind: string | null; // "panel", or "window" for one from before the panel
  title: string;
  created: string;
  updated: string | null;
  session: string;
  issue: string | null;
  agent: string | null; // the agent it is with
  bare: boolean; // no agent and no rein prompt
  named: string | null; // the title the user gave it
  from: string | null; // the script whose message started it
  automation: string | null; // the automation whose run it was, while rein ran automations (until 11 Nov)
  deleted: string | null; // when the user deleted it: out of sight
  lead?: string | null;
  teammate?: string | null;
  threads?: string[] | null; // its links
  state: State;
  waiting_on?: string | null; // in waiting, what its agent said it waits on
  labels: Record<string, string> | null; // the server's labels.ts
}

// A row of the Inbox (the server's inbox.ts): what a session last did for you, and whether you read it. The sidebar's count, the Inbox's list and each dot all read these.
export interface InboxRow {
  id: string; // the session's id, or a row's own key
  slug: string; // what the row opens: the chat's id
  session: string | null;
  title: string; // as it was when written
  agent: string | null; // the chat's agent, if any
  why: string;
  says: string; // the second line, after who
  waits: boolean; // listed, read or not, until answered
  at: number; // when it happened, in seconds
  read: number | null; // when you read it, in seconds; null while unread
  gone?: number | null; // when you deleted it: out of the Inbox until something newer comes
  marked?: number | null; // when you marked it unread
}

// A thread on diff lines and its comments (the server's comments.ts): the lines, by side
// and number, and the user's and the session's words on them, a comment of the user's pending until its review goes.
export interface DiffThread {
  id: string;
  change: string;
  path: string;
  blob: string | null;
  old: string | null;
  start_side: "old" | "new";
  start_line: number;
  side: "old" | "new";
  line: number;
  quote: string;
  created: number;
  resolved: number | null;
  resolved_by: "you" | "claude" | null;
  fixed_in: string | null;
}
export interface DiffComment {
  id: string;
  thread: string;
  author: "you" | "claude";
  body: string;
  at: number;
  sent: number | null;
  review: string | null;
}

// One change from rein's log: the row as it is now, or null once deleted. kind is its table.
interface Change { seq: number; kind: string; key: string; row: Record<string, unknown> | null }

export type SyncMessage =
  | { type: "snapshot"; app?: string; version?: string; log: string; seq: number; rows: { chats: Chat[]; inbox: InboxRow[]; diff_threads?: DiffThread[]; diff_comments?: DiffComment[] } }
  | { type: "changes"; app?: string; version?: string; after: number; changes: Change[] };

const ROWS = { deep: false };

export type Rows = Extract<SyncMessage, { type: "snapshot" }>["rows"];

// Every chat and Inbox row, in memory. The screen draws from here, and MobX redraws only what read a field that changed.
export class Synced {
  chats = observable.map<string, Chat>([], ROWS); // by id
  inbox = observable.map<string, InboxRow>([], ROWS); // by id
  diffThreads = observable.map<string, DiffThread>([], ROWS); // by id
  diffComments = observable.map<string, DiffComment>([], ROWS); // by id
  connected = false;
  log = ""; // the name of rein's log these rows follow
  seq = -1; // the last change of it applied

  constructor() {
    makeAutoObservable(this);
  }

  private hold(rows: Rows) {
    this.chats.replace((rows.chats ?? []).map((c) => [c.id, c])); // none from a rein before the table
    this.inbox.replace((rows.inbox ?? []).map((r) => [r.id, r]));
    this.diffThreads.replace((rows.diff_threads ?? []).map((t) => [t.id, t]));
    this.diffComments.replace((rows.diff_comments ?? []).map((c) => [c.id, c]));
  }

  draw(rows: Rows, log: string, seq: number) {
    if (this.seq >= 0) return;
    this.hold(rows);
    this.log = log;
    this.seq = seq;
  }

  get rows(): Rows {
    return { chats: [...this.chats.values()], inbox: [...this.inbox.values()], diff_threads: [...this.diffThreads.values()],
      diff_comments: [...this.diffComments.values()] };
  }

  // Apply what rein sent; false when it does not follow on from the last change applied, so one was missed and the
  // socket must ask again.
  apply(message: SyncMessage): boolean {
    if (message.type === "snapshot") {
      this.hold(message.rows);
      this.log = message.log;
      this.seq = message.seq;
      return true;
    }
    if (message.after !== this.seq) return false;
    const tables: Record<string, Map<string, unknown>> = { chats: this.chats, inbox: this.inbox, diff_threads: this.diffThreads,
      diff_comments: this.diffComments };
    for (const c of message.changes) {
      const table = tables[c.kind]; // a table this app does not hold yet is a newer rein's
      if (table && c.row) table.set(c.key, c.row);
      else table?.delete(c.key);
      this.seq = c.seq;
    }
    return true;
  }

  setConnected(connected: boolean) {
    this.connected = connected;
  }

  get chatOfSession(): Map<string, Chat> {
    return new Map([...this.chats.values()].map((c) => [c.session, c]));
  }

  // The Inbox's unread rows, which the sidebar counts and the Inbox marks with a dot.
  get unread(): InboxRow[] {
    return [...this.inbox.values()].filter((r) => r.read === null);
  }

}

export const synced = new Synced();
