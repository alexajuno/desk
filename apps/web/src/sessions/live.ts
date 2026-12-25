// One session as the panel draws it, kept current over its socket (the server's live.ts): the conversation's items,
// the reply streaming now, whether a turn runs, the questions waiting on the user, and what runs beside it. A dropped socket, such as
// desk restarting, connects again each second, and the server's hello brings back whatever was missed.
import { action, makeObservable, observable, observableRef, observableShallow, runInAction } from "mobx";
import { useEffect } from "react";
import { postJson, reason } from "../api/http";
import { toast } from "luic";
import { forget, keep, kept, type Kept } from "../sync/kept";
import type { MateTask } from "./mates";
import type { Context } from "./models";
import * as opening from "./opening";

export interface Item {
  t: "you" | "text" | "thinking" | "tool" | "result" | "note" | "came" | "mate";
  key: string;
  msg?: string;
  text?: string;
  id?: string;
  name?: string;
  summary?: string;
  input?: string;
  command?: string; // a Bash call's command, whole
  at?: number; // when a message or a tool call was made
  more?: number; // a command's output cut to its end: how many of its lines came before
  error?: boolean;
  images?: number;
  file?: string;
  yours?: boolean;
  opens?: boolean;
  files?: string[]; // the names of the files attached by path
  queued?: boolean; // a message of yours Claude read in the middle of a turn
  compact?: boolean; // a compaction's note, which the rail marks (ChatNav.tsx)
  sends?: string[]; // a message's: the other messages Claude Code read with it, as one, by the uuids they were sent with
  came?: Came; // what came in, which a chat desk started from it opens on
  patch?: Patch; // an edit's result: the lines it changed
  from?: string;
  report?: string;
  kind?: "finished" | "message" | "done";
  root?: RootRun;
}

export interface RootRun { id: string; at: number; user: string; command: string; exit: number | null }

export function withRoots(items: Item[], roots: RootRun[], fromStart: boolean): Item[] {
  if (!roots.length) return items;
  const since = items.find((i) => i.at)?.at ?? Infinity, all: Item[] = [];
  const lines = roots.filter((r) => fromStart || r.at >= since).map((root): Item => ({ t: "note", key: `root:${root.id}`, at: root.at, root }));
  let n = 0;
  for (const item of items) {
    while (n < lines.length && item.at && lines[n].at! < item.at) all.push(lines[n++]);
    all.push(item);
  }
  return [...all, ...lines.slice(n)];
}

// An edit's lines (the server's transcript.ts): left is how many past them the chat is not sent.
export interface Patch { added: number; deleted: number; hunks: { lines: [kind: " " | "+" | "-", old: number | null, now: number | null, text: string][] }[]; left?: number }

// A Slack or mail thread, or an automation's run, as the chat desk started from it read it (the server's transcript.ts,
// Came), drawn as a card at the chat's top (Came.tsx); or a followed thread's new messages, which woke the chat later
// in its talk, drawn where they came.
export interface Came {
  source: "slack" | "mail" | "jira" | "github" | "automation";
  name: string;
  kind: string;
  link?: string; // the thread in Slack or Gmail, none on an automation's run
  said: { who: string; at: number; text: string }[]; // oldest first; at in seconds
  fresh?: boolean; // the new messages of a wake, not the thread as the chat started on it
}

export interface Ask {
  id: string;
  tool: string;
  input: Record<string, unknown>;
}

export interface Block {
  msg: string;
  index: number;
  kind: string;
  text: string;
  name?: string;
}

// Something Claude Code runs beside the conversation now (the host's task, host.ts): a subagent, a background command,
// a watch.
export interface Task {
  id: string;
  tool?: string; // the Agent or Bash call that started it
  kind: string; // Claude Code's task type: local_agent, local_bash, …
  description: string;
  agent?: string; // a subagent's type
  background: boolean;
  since: number;
  doing?: string; // its latest step
  steps?: number; // a subagent's tool calls so far
}

// What holds the turn up, which the working line says. A limit's window is the plan's limit that was hit, such as
// "five_hour".
export type Status = { kind: "retry"; error: string; attempt: number; of: number; until: number } | { kind: "compacting" } | { kind: "limit"; window?: string; resets?: number };

export interface Meta {
  id: string;
  title: string;
  cwd: string;
  folder: string;
  issue: { slug: string; title: string; state: string } | null;
  chat: boolean;
  agent: string | null; // the agent a chat is with
  bare: boolean; // a chat with no agent and no desk prompt
  picked: boolean; // a new chat's folder, picked in its composer
  runs: { model: string; name: string; effort: string; efforts?: string[] }; // for the composer's chip
  usage?: { context: Context | null }; // shown outright in the composer; none from a desk before 31 Oct
  lead?: string;
  lead_issue?: string | null;
  teammate?: string;
}

// A file attached in the composer. An image Claude takes inline (PNG, JPEG, GIF, WebP) has a thumbnail and goes in the
// message itself; any other file desk keeps on disk, and the message names it by its path (the server's uploads.ts).
export interface Attachment {
  name: string;
  media_type: string;
  data: string; // base64
  size: number;
  url?: string; // an inline image's, for the thumbnail
}

interface Pending {
  key: string; // its uuid too, by which ↑ takes it back from Claude's queue
  text: string;
  attached: Attachment[];
  at: number; // when it was sent
  lost?: boolean; // still not in the transcript well after the turn ended: lost on the way
  mid?: boolean; // sent while Claude worked, so it waits in Claude Code's queue; one sent while idle starts the turn
}

// How long a message may stay out of the transcript once the turn has ended before the panel calls it not sent: a new
// chat's first message waits on its session starting, with no turn shown meanwhile.
const LOST_AFTER = 8000;

const words = (text: string) => text.replace(/\s+/g, " ").trim();

const AT = "/api/live"; // where desk answers for a session

export interface KeptChat extends Kept { meta: Meta; items: Item[]; plan: MateTask[]; ran?: RootRun[] }

const SAID = 16;
const FAR = 200;
const says = (i: Item) => i.t === "you" || i.t === "text" || i.t === "came" || i.t === "mate";
export const asks = (i: Item) => i.t === "you" || (i.t === "came" && Boolean(i.came));

export function cutOf(items: Item[]): number {
  let said = 0, at = items.length;
  while (at > 0 && said < SAID) if (says(items[--at])) said++;
  for (let n = at; n >= 0 && at - n < FAR; n--) if (items[n].opens) return n;
  for (let n = at - 1; n >= 0; n--) if (items[n].t === "text") return n + 1;
  return 0;
}


export class LiveSession {
  id: string;
  private at: string;
  items: Item[] = [];
  results = observable.map<string, Item>([], { deep: false }); // a tool step's result, by the step's id
  meta: Meta | null = null;
  working = false;
  since = 0; // when the turn began, for the time it has run
  asks: Ask[] = [];
  tasks: Task[] = []; // what runs beside the conversation now
  status: Status | null = null;
  partial: Block[] = [];
  pending: Pending[] = []; // sent, and not yet in the transcript
  connected = false;
  loaded = false;
  greeted = 0;
  askedOlder = 0;
  complete = false;
  plan: MateTask[] = [];
  ran: RootRun[] = [];
  private saving: { timer: number; at: number } | null = null;
  private ws: WebSocket | null = null;
  private users = 0;
  private readers = 0; // of the users, the views that show its conversation; the dock's pill shows only whether it works
  private retry: number | null = null;
  private check: number | null = null; // for messages still pending after the turn ended
  private moving: Promise<void> = Promise.resolve(); // a new chat starting again in the folder picked, which its first message waits for
  private picking = 0;
  private settled: Meta["runs"] | null = null;
  private editing: Pending | null = null; // an edit's new message, pending once the server drops what it replaces

  constructor(id: string) {
    this.id = id;
    this.at = `${AT}/${id}`;
    makeObservable(this, {
      items: observableShallow, meta: observableRef, working: observable, since: observable, asks: observableRef, tasks: observableRef,
      status: observableRef, partial: observable,
      pending: observable, connected: observable, loaded: observable, greeted: observable, complete: observable, plan: observableRef, ran: observableRef, apply: action, draw: action, before: action, sending: action, sent: action, took: action, shows: action,
      lose: action,
    });
  }

  get open() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  use(reads: boolean) {
    if (reads) this.readers++;
    if (this.users++ === 0) this.connect();
    else if (reads) this.visible();
  }

  release(reads: boolean) {
    if (reads && --this.readers === 0) this.visible();
    if (--this.users > 0) return;
    this.save(0);
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.ws?.close();
    this.ws = null;
  }

  private connect() {
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${this.at}`);
    this.ws = ws;
    if (!this.loaded) void kept<KeptChat>("chats", this.id).then((had) => had && this.draw(had));
    opening.socketNew(this.id);
    ws.onopen = () => {
      opening.socketOpen(this.id);
      this.visible();
    };
    ws.onmessage = (e) => {
      const event = JSON.parse(e.data);
      if (event.type === "hello") opening.hello(this.id, e.data.length, event.items?.length ?? 0, event.took);
      if (event.type === "older") return void this.fill(event.pages, event.items);
      this.apply(event);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.apply({ type: "dropped" });
      this.retry = window.setTimeout(() => { this.retry = null; if (this.users > 0) this.connect(); }, 1000);
    };
  }

  // Whether the user can see this session's conversation now: desk's Inbox leaves out a reply read as it came. The
  // pill of a chat you left is not reading it, so its reply waits in the Inbox.
  visible() {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: "visible", visible: this.readers > 0 && !document.hidden }));
  }

  draw(had: KeptChat) {
    if (this.loaded) return;
    this.meta = had.meta;
    this.plan = had.plan;
    this.ran = had.ran ?? [];
    this.take(had.items);
    this.loaded = true;
  }

  private begin(items: Item[], whole: boolean) {
    const first = items.find((i) => i.t !== "result")?.key, at = whole ? -1 : this.items.findIndex((i) => i.key === first);
    if (at < 0) {
      this.results.clear();
      this.askedOlder = 0;
      this.complete = whole;
    }
    this.items = at < 0 ? [] : this.items.slice(0, at);
    this.take(items);
  }

  private async fill(pages: string[], items: Item[]) {
    if (this.complete) return;
    const ws = this.ws;
    const asked = pages.map((name, n) => fetch(`${this.at}/older/${n}/${name}`, { priority: "low" })
      .then(async (res) => (res.ok ? ((await res.json()) as Item[]) : null)).catch(() => null));
    let older = items;
    const draw = () => new Promise<void>((done) => requestIdleCallback(() => {
      if (this.ws === ws) this.before(older);
      older = [];
      done();
    }, { timeout: 300 }));
    let drawing = draw();
    for (const page of asked.reverse()) {
      const before = await page;
      if (this.ws !== ws) return;
      if (!before) return void ws?.close();
      if (!older.length) drawing = draw();
      older = [...before, ...older];
    }
    await drawing;
    runInAction(() => { this.complete = this.ws === ws; });
  }

  before(older: Item[]) {
    const said = older.filter((i) => i.t !== "result"), at = said.findIndex((i) => i.key === this.items[0]?.key);
    if (!said.length || this.items.some((i) => i.key === said[0].key)) return;
    for (const i of older) if (i.t === "result" && !this.results.has(i.id!)) this.results.set(i.id!, i);
    const added = at < 0 ? said : said.slice(0, at);
    this.askedOlder += added.filter(asks).length;
    this.items = [...added, ...this.items];
  }

  private save(wait: number) {
    const at = Date.now() + wait;
    if (this.saving && this.saving.at <= at) return;
    if (this.saving) clearTimeout(this.saving.timer);
    this.saving = { at, timer: window.setTimeout(() => {
      this.saving = null;
      if (!this.meta || !this.greeted || !this.items.length) return;
      const items = this.items.slice(cutOf(this.items)).flatMap((i) => (i.id && this.results.has(i.id) ? [i, this.results.get(i.id)!] : [i]));
      void keep<KeptChat>("chats", { key: this.id, at: Date.now(), meta: this.meta, items, plan: this.plan, ran: this.ran });
    }, wait) };
  }

  apply(e: Record<string, unknown>) {
    switch (e.type) {
      case "hello": {
        this.meta = e.meta as Meta;
        this.plan = (e.plan as MateTask[]) ?? [];
        this.ran = (e.ran as RootRun[]) ?? [];
        this.begin(e.items as Item[], e.whole !== false);
        this.setWorking(Boolean(e.working));
        this.asks = (e.asks as Ask[]) ?? [];
        this.partial = (e.partial as Block[]) ?? [];
        this.tasks = []; // the host's own hello brings them, when it holds the session
        this.status = null;
        this.connected = true;
        this.loaded = true;
        this.greeted++;
        break;
      }
      case "items":
        this.take(e.items as Item[]);
        break;
      // An edit, here or in another tab, took the conversation back to before the message `key`.
      case "rewound": {
        const at = this.items.findIndex((i) => i.key === e.key);
        if (at >= 0) this.items = this.items.slice(0, at);
        this.partial = [];
        this.pending = this.editing && this.editing.key === e.uuid ? [this.editing] : [];
        if (this.pending.length) this.setWorking(true);
        break;
      }
      case "stream": {
        const { msg, index, kind, name, text } = e as unknown as Block;
        let b = this.partial.find((x) => x.msg === msg && x.index === index);
        if (!b) {
          this.partial.push({ msg, index, kind, name, text: "" });
          b = this.partial[this.partial.length - 1];
        }
        b.text += text;
        break;
      }
      case "working":
        this.setWorking(Boolean(e.working), e.since as number | undefined);
        if (e.asks) this.asks = e.asks as Ask[];
        if (e.tasks) this.tasks = e.tasks as Task[];
        if ("status" in e) this.status = e.status as Status | null;
        if (e.partial) this.partial = e.partial as Block[];
        if (!e.working) this.partial = [];
        break;
      case "asks":
        this.asks = e.asks as Ask[];
        break;
      case "tasks":
        this.tasks = e.tasks as Task[];
        break;
      case "ran":
        this.ran = e.ran as RootRun[];
        this.save(1000);
        break;
      case "status":
        this.status = e.status as Status | null;
        break;
      case "meta":
        this.meta = this.picking && this.meta ? { ...(e.meta as Meta), runs: this.meta.runs } : (e.meta as Meta);
        break;
      case "dropped":
        this.connected = false;
        break;
    }
  }

  private setWorking(on: boolean, since?: number) {
    if (on && (since || !this.working)) this.since = since ?? Date.now();
    if (this.working && !on) this.save(1000);
    this.working = on;
    // From the turn's end, not from the server's every word that it still doesn't work.
    if (on && this.check) {
      clearTimeout(this.check);
      this.check = null;
    } else if (!on && this.pending.length && !this.check) this.check = window.setTimeout(() => { this.check = null; this.lose(); }, LOST_AFTER);
  }

  // A message still out of the transcript well after its turn ended was never read, and never will be: lost on the way,
  // such as with desk's restart while it waited for a turn in Claude Code's daemon. It says so, for the user to send
  // again. One starting with < shows in no transcript (transcript.ts, typed), so its absence says nothing.
  lose() {
    if (this.working) return;
    for (const p of this.pending) if (Date.now() - p.at >= LOST_AFTER && !p.text.trimStart().startsWith("<")) p.lost = true;
  }

  // A message now in the transcript is sent: one pending message, or several in a row that Claude Code read as one,
  // joined by line breaks.
  private arrived(text: string, key?: string, sends: string[] = []) {
    // Sent with their uuids, which the transcript keeps: the first one's as its own, the others' as sends.
    const keys = [key, ...sends], before = this.pending.length;
    this.pending = this.pending.filter((p) => !keys.includes(p.key));
    if (this.pending.length < before) return;
    const want = words(text);
    for (let i = 0; i < this.pending.length; i++) {
      let joined = "";
      for (let j = i; j < this.pending.length; j++) {
        joined = words(`${joined} ${this.pending[j].text}`);
        if (joined === want) return void this.pending.splice(i, j - i + 1);
        if (!want.startsWith(joined)) break;
      }
    }
  }

  private take(items: Item[]) {
    const said: Item[] = [];
    for (const item of items) {
      if (item.t === "result") {
        this.results.set(item.id!, item);
        continue;
      }
      said.push(item);
      // A block now in the transcript stops streaming, and so do the reply's blocks before it, such as a thought
      // that showed no words.
      if (item.msg) {
        const kind = item.t === "tool" ? "tool_use" : item.t;
        const done = this.partial.find((b) => b.msg === item.msg && b.kind === kind);
        if (done) this.partial = this.partial.filter((b) => b.msg !== item.msg || b.index > done.index);
      }
      if (item.t === "you") this.arrived(item.text ?? "", item.key, item.sends);
    }
    if (said.length) this.items = [...this.items, ...said];
    if (this.ws) this.save(this.working ? 15_000 : 1000);
  }

  sending(text: string, attached: Attachment[]): Pending {
    const p = { key: crypto.randomUUID(), text, attached, at: Date.now(), lost: false, mid: this.working };
    this.pending.push(p);
    if (!this.working) this.setWorking(true); // drawn at once; the server's word follows
    return p;
  }

  // A refused message leaves the chat, and the turn it drew at once with it: none started.
  sent(p: Pending, ok: boolean) {
    if (ok) return;
    this.pending = this.pending.filter((x) => x.key !== p.key);
    if (!p.mid) this.setWorking(false);
  }

  async send(text: string, attached: Attachment[], now = false) {
    const p = this.sending(text, attached);
    await this.moving;
    const images = attached.filter((a) => a.url).map(({ media_type, data }) => ({ media_type, data }));
    const files = attached.filter((a) => !a.url).map(({ name, data }) => ({ name, data }));
    const res = await postJson(`${this.at}/send`, { text, images, ...(files.length ? { files } : {}), uuid: p.key,
      ...(now ? { now: true } : {}) });
    this.sent(p, res.ok);
    if (!res.ok) toast(await reason(res));
    return res.ok;
  }

  // An earlier message sent again in new words: the conversation goes back to before it, as in claude.ai.
  async edit(key: string, text: string): Promise<boolean> {
    const p = { key: crypto.randomUUID(), text: text.trim(), attached: [], at: Date.now() };
    this.editing = p;
    const res = await postJson(`${this.at}/edit`, { key, text, uuid: p.key });
    this.editing = null;
    if (!res.ok) {
      this.took(this.pending.filter((x) => x.key === p.key));
      toast(await reason(res));
    }
    return res.ok;
  }

  // ↑ in the composer, as in Claude Code's terminal: the messages queued while Claude works come back from its queue,
  // joined, for the user to edit. One Claude has read already stays in the chat; one not sent comes back as it is.
  async withdraw(): Promise<{ text: string; attached: Attachment[] } | null> {
    const queued = this.pending.filter((p) => p.mid || p.lost), back: Pending[] = [];
    let read = 0;
    for (const p of queued) {
      if (p.lost) {
        back.push(p);
        continue;
      }
      const res = await postJson(`${this.at}/withdraw`, { uuid: p.key });
      if (!res.ok) {
        toast(await reason(res));
        break;
      }
      if ((await res.json()).withdrawn) back.push(p);
      else read++;
    }
    this.took(back);
    if (read) toast(queued.length === 1 ? "Claude has read it already." : `Claude has read ${read} of them already.`);
    return back.length ? { text: back.map((p) => p.text).filter(Boolean).join("\n"), attached: back.flatMap((p) => p.attached) } : null;
  }

  // Ctrl+Enter while Claude works, as Claude Code's send now: the queued messages and what is typed go in at once, as
  // one message. Claude Code takes no word to hurry a message it holds, so the queued ones are taken back and sent
  // again. What could not go comes back, for the box.
  async sendNow(text: string, attached: Attachment[]): Promise<{ text: string; attached: Attachment[] } | null> {
    const back = await this.withdraw();
    const all = { text: [back?.text, text].filter(Boolean).join("\n"), attached: [...(back?.attached ?? []), ...attached] };
    if (!all.text && !all.attached.length) return null;
    return (await this.send(all.text, all.attached, true)) ? null : all;
  }

  took(back: Pending[]) {
    this.pending = this.pending.filter((p) => !back.some((b) => b.key === p.key));
  }

  // A message not sent, sent again as it was.
  resend(p: Pending) {
    this.took([p]);
    return this.send(p.text, p.attached);
  }

  async interrupt() {
    const res = await postJson(`${this.at}/interrupt`);
    if (!res.ok) toast(await reason(res));
  }

  // Pick the model or effort: the chip shows it at once, and the server's next meta confirms it, as Claude Code says it,
  // since a model Claude Code moves to may bring an effort of its own. True once it is set.
  async pick(set: { model?: string; effort?: string }, shown: Partial<Meta["runs"]> = {}) {
    if (!this.picking) this.settled = this.meta?.runs ?? null;
    if (this.meta) this.shows({ ...this.meta, runs: { ...this.meta.runs, ...set, ...shown } });
    this.picking++;
    const asked = this.moving.then(() => postJson(`${this.at}/model`, set)).catch(() => null);
    this.moving = asked.then(() => {});
    const res = await asked;
    const effort = res?.ok ? ((await res.json()) as { effort: string }).effort : null;
    this.picking--;
    if (effort !== null) {
      if (this.settled) this.settled = { ...this.settled, ...set, ...shown, effort };
      if (!this.picking && this.meta) this.shows({ ...this.meta, runs: { ...this.meta.runs, effort } });
      return true;
    }
    if (!this.picking && this.meta && this.settled) this.shows({ ...this.meta, runs: this.settled });
    toast(res ? await reason(res) : "desk did not answer");
    return false;
  }

  // The composer's folder chip, before the first message: the chat's session starts again in the folder. Picks go one
  // after another.
  startIn(folder: string) {
    const was = this.meta;
    if (was) this.shows({ ...was, folder, picked: true });
    this.moving = this.moving.then(async () => {
      const res = await postJson(`${this.at}/folder`, { folder });
      if (res.ok) return this.shows(await res.json());
      if (was) this.shows(was);
      toast(await reason(res));
    });
  }

  shows(meta: Meta) {
    this.meta = meta;
  }

  async answer(ask: string, result: Record<string, unknown>) {
    this.asks = this.asks.filter((a) => a.id !== ask);
    const res = await postJson(`${this.at}/answer`, { ask, result });
    if (!res.ok) toast(await reason(res));
  }

  async sudo(ask: string, password?: string) {
    const url = `${this.at}/sudo/${ask}`;
    const res = await (password === undefined ? fetch(url, { method: "DELETE" }) : postJson(url, { password })).catch(() => null);
    if (!res) return "desk does not answer. Try again once it does.";
    return res.ok ? "" : reason(res);
  }
}

const open = new Map<string, LiveSession>();
const keyOf = (id: string, harness: boolean) => `${harness ? "page" : "panel"}/${id}`;

// The chats this tab holds in memory, and the items they hold, for a slow open's log (opening.ts).
export function held() {
  let items = 0;
  for (const s of open.values()) items += s.items.length;
  return { chats: open.size, items };
}

export const isOpen = (id: string) => [true, false].some((harness) => open.get(keyOf(id, harness))?.open);

export function live(id: string, harness = false): LiveSession {
  const key = keyOf(id, harness);
  let s = open.get(key);
  if (!s) open.set(key, (s = new LiveSession(id)));
  return s;
}

// A chat's own title, from its head or the sidebar's menu: an open chat shows it at once, and the server's next meta
// confirms it. An empty one gives the chat back Claude Code's title.
// A sidebar row's Pin and Unpin. The frame desk sends back moves the row.
export async function pinChat(id: string, pinned: boolean) {
  const res = await postJson(`/api/live/${id}/pin`, { pinned });
  if (!res.ok) toast(await reason(res));
}

export async function renameChat(id: string, title: string) {
  const s = open.get(keyOf(id, false)), was = s?.meta;
  if (s && was && title) s.shows({ ...was, title });
  const res = await postJson(`/api/live/${id}/title`, { title });
  if (!res.ok) {
    if (s && was) s.shows(was);
    toast(await reason(res));
  }
}

// A chat's Delete, which takes it out of sight and keeps its files (the server's chats.ts, remove), and its toast's Undo,
// which hands back the backlog issue the delete dropped, for desk to put back.
export async function deleteChat(id: string, deleted = true, dropped?: string): Promise<boolean> {
  const res = await postJson(`/api/live/${id}/delete`, { deleted, dropped });
  if (!res.ok) toast(await reason(res));
  else if (deleted) {
    void forget("chats", id);
    const answer = (await res.json()) as { dropped?: string };
    toast("Chat deleted", { label: "Undo", run: () => deleteChat(id, false, answer.dropped) });
  }
  return res.ok;
}

// The session, connected while the component that draws it is on screen; one that shows no conversation (reads false)
// leaves its replies unread.
export function useLive(id: string | null, reads = true, harness = false): LiveSession | null {
  const s = id ? live(id, harness) : null;
  useEffect(() => {
    if (!s) return;
    s.use(reads);
    const seen = () => s.visible();
    document.addEventListener("visibilitychange", seen);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      s.release(reads);
    };
  }, [s, reads]);
  return s;
}

// A session on its own page, /sessions/<id> (harness/SessionPage.tsx), on the same view.
export const useHarness = (id: string) => useLive(id, true, true)!;
