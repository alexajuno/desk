import { makeAutoObservable, observable } from "mobx";
import type { Priority, State } from "../lib/desk";

// The rows desk syncs (the server's sync.ts and db.ts): every issue, chat and Inbox row, each as its table
// holds it, less what the app is not sent. The app works out what it shows from these, as a list and its count from the same rows, so the
// two cannot disagree.

// An issue: every field of its issue.md but the description.
export interface Issue {
  slug: string;
  title: string;
  priority: Priority;
  state: State;
  parent: string | null;
  due: string | null;
  labels: Record<string, string> | null; // the server's labels.ts
  folder: string | null;
  link: string | null;
  landing: string | null;
  landed: string | null; // in done, where its session said the work landed
  waiting_on: string | null;
  waiting_since: string | null;
  created: string;
}

// A chat (the server's chats.ts): a session desk keeps, desk's own, an agent's or a bare one, with the issue it works.
export interface Chat {
  id: string;
  kind: string | null; // "panel", or "window" for one from before the panel
  title: string;
  created: string;
  updated: string | null;
  session: string;
  issue: string | null;
  agent: string | null; // the agent it is with
  bare: boolean; // no agent and no desk prompt
  named: string | null; // the title the user gave it
  from: string | null; // the script whose message started it
  automation: string | null; // the automation whose run it was, while desk ran automations (until 11 Nov)
  deleted: string | null; // when the user deleted it: out of sight
  threads?: string[] | null; // the Slack and mail threads it follows (the server's chats.ts), whose Claude's drafts open in its box (sessions/YourReply.tsx)
  labels?: Record<string, string> | null; // the labels the user or its agent put on it, for the pool's rules (sessions/labels.ts)
}

// A row of the Inbox (the server's inbox.ts): what a session last did for you, or a thread or
// a deadline, and whether you read it. The sidebar's count, the Inbox's list and each dot all read these.
export interface InboxRow {
  id: string; // the session's id, or a row's own key
  slug: string; // what the row opens: the issue's slug, or the id of a chat with no issue
  issue: boolean; // whether slug names an issue
  session: string | null;
  title: string; // as it was when written: an issue's row shows its issue's own
  agent: string | null; // the agent of a chat with no issue
  why: string;
  says: string; // the second line, after who
  kind: "needs" | "review"; // review: Approve decides it
  waits: boolean; // listed, read or not, until answered
  at: number; // when it happened, in seconds
  read: number | null; // when you read it, in seconds; null while unread
  gone?: number | null; // when you deleted it: out of the Inbox until something newer comes
  marked?: number | null; // when you marked it unread
  source?: "slack" | "mail" | null; // a Slack thread's, DM's or mail thread's row (the server's notices.ts); its why is now or later
  who?: string | null; // who wrote the thread's newest message
}

// A reply to a Slack thread, DM or mail thread, as the user (the server's replies.ts): Claude's draft on the card above
// the thread's composer, then what the user's Send posted.
export interface Reply {
  id: string;
  thread: string; // the thread's Inbox row's slug
  source: "slack" | "mail";
  text: string;
  whom: string; // where it goes: "in #imagenhub, in minhnt's thread", "to Talent team <talent@…>"
  state: "draft" | "sending" | "sent" | "failed" | "kept"; // kept: a test desk sends nothing
  at: number;
  sent: number | null;
  link: string;
  error: string;
}

// A thread on a step's diff lines and its comments (the server's comments.ts): the lines on the step's commit, by side
// and number, and the user's and the session's words on them, a comment of the user's pending until its review goes.
export interface DiffThread {
  id: string;
  issue: string;
  place: string;
  commit: string;
  path: string;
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

// One change from desk's log: the row as it is now, or null once deleted. kind is its table.
interface Change { seq: number; kind: string; key: string; row: Record<string, unknown> | null }

export type SyncMessage =
  | { type: "snapshot"; log: string; seq: number; rows: { issues: Issue[]; chats?: Chat[]; inbox?: InboxRow[]; replies?: Reply[]; diff_threads?: DiffThread[]; diff_comments?: DiffComment[] } }
  | { type: "changes"; after: number; changes: Change[] }
  | { type: "files"; slugs: string[] };


// Every issue, chat, Inbox row and tab, in memory. The screen draws from here, and MobX redraws only what read a field that changed.
export class IssueStore {
  bySlug = observable.map<string, Issue>();
  chats = observable.map<string, Chat>(); // by id
  inbox = observable.map<string, InboxRow>(); // by id
  replies = observable.map<string, Reply>(); // by id
  diffThreads = observable.map<string, DiffThread>(); // by id
  diffComments = observable.map<string, DiffComment>(); // by id
  files = observable.map<string, number>(); // slug: how many times its other files changed (a plan, a result)
  connected = false;
  log = ""; // the name of desk's log these rows follow
  seq = -1; // the last change of it applied

  constructor() {
    makeAutoObservable(this);
  }

  // Apply what desk sent; false when it does not follow on from the last change applied, so one was missed and the
  // socket must ask again.
  apply(message: SyncMessage): boolean {
    if (message.type === "files") {
      for (const slug of message.slugs) this.files.set(slug, (this.files.get(slug) ?? 0) + 1);
      return true;
    }
    if (message.type === "snapshot") {
      this.bySlug.replace(message.rows.issues.map((i) => [i.slug, i]));
      this.chats.replace((message.rows.chats ?? []).map((c) => [c.id, c])); // none from a desk before the table
      this.inbox.replace((message.rows.inbox ?? []).map((r) => [r.id, r]));
      this.replies.replace((message.rows.replies ?? []).map((r) => [r.id, r]));
      this.diffThreads.replace((message.rows.diff_threads ?? []).map((t) => [t.id, t]));
      this.diffComments.replace((message.rows.diff_comments ?? []).map((c) => [c.id, c]));
      this.log = message.log;
      this.seq = message.seq;
      return true;
    }
    if (message.after !== this.seq) return false;
    const tables: Record<string, Map<string, unknown>> = { issues: this.bySlug, chats: this.chats, inbox: this.inbox, replies: this.replies,
      diff_threads: this.diffThreads, diff_comments: this.diffComments };
    for (const c of message.changes) {
      const table = tables[c.kind]; // a table this app does not hold yet is a newer desk's
      if (table && c.row) table.set(c.key, c.row);
      else table?.delete(c.key);
      this.seq = c.seq;
    }
    return true;
  }

  setConnected(connected: boolean) {
    this.connected = connected;
  }

  // Each issue's chat, by slug: the newest agent chat on it, as the server's chats.ts picks it. An issue holds no session
  // of its own since 29 Oct: its chat holds it, and says which issue it works.
  get chatOfIssue(): Map<string, Chat> {
    const made = new Map<string, Chat>();
    for (const c of this.chats.values()) {
      if (!c.issue || !(c.kind === "panel" || c.kind === "window")) continue;
      const had = made.get(c.issue);
      if (!had || had.created < c.created) made.set(c.issue, c);
    }
    return made;
  }

  // The session of the issue's chat, or null when it has none.
  sessionOf(slug: string): string | null {
    return this.chatOfIssue.get(slug)?.session ?? null;
  }

  // The issue whose chat the session is, or null.
  issueOf(session: string): string | null {
    for (const [slug, chat] of this.chatOfIssue) if (chat.session === session) return slug;
    return null;
  }

  // The Inbox's unread rows, which the sidebar counts and the Inbox marks with a dot.
  get unread(): InboxRow[] {
    return [...this.inbox.values()].filter((r) => r.read === null);
  }

}

export const issues = new IssueStore();
