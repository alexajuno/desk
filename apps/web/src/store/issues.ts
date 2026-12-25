import { makeAutoObservable, observable } from "mobx";
import { ID, KEY, type Priority, type State } from "../lib/desk";

// The rows desk syncs (the server's sync.ts and db.ts): every issue, chat and Inbox row, each as its table
// holds it, less what the app is not sent. The app works out what it shows from these, as a list and its count from the same rows, so the
// two cannot disagree.

// An issue: every field of its issue.md but the description.
export interface Issue {
  slug: string;
  num: number | null;
  title: string;
  priority: Priority;
  state: State;
  parent: string | null;
  due: string | null;
  labels: Record<string, string> | null; // the server's labels.ts
  links: string[] | null;
  folder: string | null;
  link: string | null;
  landing: string | null;
  landed: string | null; // in done, where its session said the work landed
  waiting_on: string | null;
  waiting_since: string | null;
  created: string;
  updated: string | null;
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
  lead?: string | null;
  teammate?: string | null;
  threads?: string[] | null;
  unsubscribed?: string[] | null;
}

// A row of the Inbox (the server's inbox.ts): what a session last did for you, or a deadline, and whether you read it. The sidebar's count, the Inbox's list and each dot all read these.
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
  source?: "jira" | "github" | "slack" | null; // where the news on a chat's row came from (the server's pages.ts, withNews); its why is now or later
  who?: string | null; // who wrote the thread's newest message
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

export interface IssueThread {
  id: string;
  issue: number;
  created: number;
  asked: number | null;
  resolved: number | null;
  resolved_by: "you" | "claude" | null;
}
export interface IssueComment {
  id: string;
  thread: string;
  author: "you" | "claude";
  body: string;
  at: number;
  edited: number | null;
}
export interface IssueEvent {
  id: number;
  issue: number;
  at: number;
  who: "you" | "claude" | "desk" | null;
  kind: "created" | "state" | "priority" | "title" | "due" | "parent" | "label" | "file";
  was: string | null;
  now: string | null;
}

// One change from desk's log: the row as it is now, or null once deleted. kind is its table.
interface Change { seq: number; kind: string; key: string; row: Record<string, unknown> | null }

export type SyncMessage =
  | { type: "snapshot"; app?: string; version?: string; log: string; seq: number; rows: { issues: Issue[]; chats?: Chat[]; inbox?: InboxRow[]; diff_threads?: DiffThread[]; diff_comments?: DiffComment[]; issue_threads?: IssueThread[]; issue_comments?: IssueComment[] } }
  | { type: "changes"; app?: string; version?: string; after: number; changes: Change[] }
  | { type: "files"; slugs: string[] };

const ROWS = { deep: false };

export type Rows = Extract<SyncMessage, { type: "snapshot" }>["rows"];

// Every issue, chat, Inbox row and tab, in memory. The screen draws from here, and MobX redraws only what read a field that changed.
export class IssueStore {
  bySlug = observable.map<string, Issue>([], ROWS);
  chats = observable.map<string, Chat>([], ROWS); // by id
  inbox = observable.map<string, InboxRow>([], ROWS); // by id
  diffThreads = observable.map<string, DiffThread>([], ROWS); // by id
  diffComments = observable.map<string, DiffComment>([], ROWS); // by id
  issueThreads = observable.map<string, IssueThread>([], ROWS);
  issueComments = observable.map<string, IssueComment>([], ROWS);
  files = observable.map<string, number>(); // slug: how many times its other files changed (a plan, a result)
  connected = false;
  log = ""; // the name of desk's log these rows follow
  seq = -1; // the last change of it applied

  constructor() {
    makeAutoObservable(this);
  }

  private hold(rows: Rows) {
    this.bySlug.replace(rows.issues.map((i) => [i.slug, i]));
    this.chats.replace((rows.chats ?? []).map((c) => [c.id, c])); // none from a desk before the table
    this.inbox.replace((rows.inbox ?? []).map((r) => [r.id, r]));
    this.diffThreads.replace((rows.diff_threads ?? []).map((t) => [t.id, t]));
    this.diffComments.replace((rows.diff_comments ?? []).map((c) => [c.id, c]));
    this.issueThreads.replace((rows.issue_threads ?? []).map((x) => [x.id, x]));
    this.issueComments.replace((rows.issue_comments ?? []).map((x) => [x.id, x]));
  }

  draw(rows: Rows, log: string, seq: number) {
    if (this.seq >= 0) return;
    this.hold(rows);
    this.log = log;
    this.seq = seq;
  }

  get rows(): Rows {
    return { issues: [...this.bySlug.values()], chats: [...this.chats.values()], inbox: [...this.inbox.values()], diff_threads: [...this.diffThreads.values()],
      diff_comments: [...this.diffComments.values()], issue_threads: [...this.issueThreads.values()], issue_comments: [...this.issueComments.values()] };
  }

  // Apply what desk sent; false when it does not follow on from the last change applied, so one was missed and the
  // socket must ask again.
  apply(message: SyncMessage): boolean {
    if (message.type === "files") {
      for (const slug of message.slugs) this.files.set(slug, (this.files.get(slug) ?? 0) + 1);
      return true;
    }
    if (message.type === "snapshot") {
      this.hold(message.rows);
      this.log = message.log;
      this.seq = message.seq;
      return true;
    }
    if (message.after !== this.seq) return false;
    const tables: Record<string, Map<string, unknown>> = { issues: this.bySlug, chats: this.chats, inbox: this.inbox,
      diff_threads: this.diffThreads, diff_comments: this.diffComments, issue_threads: this.issueThreads, issue_comments: this.issueComments };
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
      if (!c.issue || c.lead || !(c.kind === "panel" || c.kind === "window")) continue;
      const had = made.get(c.issue);
      if (!had || had.created < c.created) made.set(c.issue, c);
    }
    return made;
  }

  idOf(slug: string): string | null {
    const num = this.bySlug.get(slug)?.num;
    return num ? `${KEY}-${num}` : null;
  }

  slugOfNum(num: number): string | null {
    for (const i of this.bySlug.values()) if (i.num === num) return i.slug;
    return null;
  }

  slugOfId(id: string): string | null {
    const num = Number(ID.exec(id)?.[1]);
    for (const i of this.bySlug.values()) if (i.num === num) return i.slug;
    return null;
  }

  // The session of the issue's chat, or null when it has none.
  sessionOf(slug: string): string | null {
    return this.chatOfIssue.get(slug)?.session ?? null;
  }

  followed(slug: string): { on: string[]; muted: string[]; all: string[] } {
    const mine = [...this.chats.values()].filter((c) => c.issue === slug && !c.lead && !c.deleted && (c.kind === "panel" || c.kind === "window"));
    const muted = mine.flatMap((c) => (c.threads ?? []).filter((t) => c.unsubscribed?.includes(t)));
    const on = mine.flatMap((c) => (c.threads ?? []).filter((t) => !c.unsubscribed?.includes(t)));
    return { on, muted, all: [...on, ...muted, ...(this.bySlug.get(slug)?.links ?? [])] };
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
