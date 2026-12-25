import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { FollowedThread, Memento, Said, ThreadMessage, ThreadProvider, ThreadSummary } from "desk";
import { WebSocket } from "ws";

export interface Door {
  setting(name: "site" | "tokenCommand" | "cookieCommand"): string;
  followed(): Promise<FollowedThread[]>;
  add(message: ThreadMessage): Promise<boolean>;
  state: Memento;
  refuse(why: string): Error;
}

export interface Timing {
  tick: number;
  quiet: number;
  hello: number;
  retry: number;
  retryMost: number;
  retrySignIn: number;
  save: number;
}

const TIMING: Timing = { tick: 30_000, quiet: 90_000, hello: 30_000, retry: 5_000, retryMost: 5 * 60_000, retrySignIn: 5 * 60_000, save: 5 * 60_000 };

const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
const ID = /^slack:([CDG][A-Z0-9]+)(?::(\d+\.\d+))?$/;
const KEPT = new Set<string | undefined>([undefined, "bot_message", "file_share", "thread_broadcast", "me_message"]);
const SIGNED_OUT = new Set(["invalid_auth", "not_authed", "token_revoked", "token_expired", "account_inactive"]);
const GONE = new Set(["channel_not_found", "not_in_channel", "thread_not_found", "message_not_found", "missing_scope"]);
const DAY = 86_400;
const BACK = 14 * DAY;
const OVERLAP = 60;
const PAGE = 200;
const LONG = 4000;
const WHOLE = 200;
const CHANNEL_WHOLE = 30;
const EXCERPT = 100;

interface Block {
  type: string;
  text?: { text?: string };
  fields?: { text?: string }[];
  elements?: { text?: string | { text?: string } }[];
}

export interface Message {
  type?: string;
  subtype?: string;
  hidden?: boolean;
  channel?: string;
  user?: string;
  bot_id?: string;
  username?: string;
  bot_profile?: { name?: string };
  text?: string;
  ts?: string;
  thread_ts?: string;
  reply_count?: number;
  latest_reply?: string;
  attachments?: { fallback?: string; pretext?: string; title?: string; text?: string }[];
  blocks?: Block[];
  files?: { name?: string; title?: string }[];
}

type Sent = Message & { channel: string; ts: string };
type Answer = Record<string, any>;

interface Pair {
  token: string;
  cookie: string;
}

interface Ended {
  at: number;
  told: string | null;
}

class SignedOut extends Error {}

class SlackError extends Error {
  code: string;
  constructor(method: string, code: string) {
    super(`${method}: ${code}`);
    this.code = code;
  }
}

const seconds = () => Date.now() / 1000;
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms).unref());
const clip = (text: string, most: number) => (text.length > most ? `${text.slice(0, most)}…` : text);
const keeps = (m: Message) => !m.hidden && KEPT.has(m.subtype) && Boolean(m.ts);
const byTime = (a: Message, b: Message) => Number(a.ts) - Number(b.ts);

export function partsOf(id: string): { channel: string; ts?: string } {
  const [, channel, ts] = ID.exec(id) ?? [];
  if (!channel) throw new Error(`${id} is not one of Slack's threads`);
  return { channel, ...(ts ? { ts } : {}) };
}

export function idFrom(given: string, site: string): string | null {
  if (ID.test(given)) return given;
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    return null;
  }
  if (url.host === "app.slack.com") {
    const [, channel, ts] = /^\/client\/[TE][A-Z0-9]+\/([CDG][A-Z0-9]+)(?:\/thread\/[CDG][A-Z0-9]+-(\d+\.\d+))?\/?$/.exec(url.pathname) ?? [];
    return channel ? `slack:${channel}${ts ? `:${ts}` : ""}` : null;
  }
  if (!site || url.origin !== new URL(site).origin) return null;
  const [, channel, whole, part] = /^\/archives\/([CDG][A-Z0-9]+)(?:\/p(\d{10})(\d{6}))?\/?$/.exec(url.pathname) ?? [];
  if (!channel) return null;
  const root = url.searchParams.get("thread_ts");
  const ts = root && /^\d+\.\d+$/.test(root) ? root : whole ? `${whole}.${part}` : "";
  return `slack:${channel}${ts ? `:${ts}` : ""}`;
}

export function rawOf(m: Message): string {
  const attached = m.attachments?.map((a) => [a.pretext, a.title, a.text || a.fallback].filter(Boolean).join("\n")).join("\n") ?? "";
  const said = m.text || attached;
  if (!m.bot_id) return said;
  const drawn = (m.blocks ?? []).flatMap((b) => {
    if (b.type === "section" || b.type === "header") return [b.text?.text, ...(b.fields ?? []).map((f) => f.text)];
    if (b.type === "context") return (b.elements ?? []).map((e) => (typeof e.text === "string" ? e.text : e.text?.text));
    return [];
  }).filter(Boolean).join("\n");
  return drawn.length >= said.length ? drawn : said;
}

export class Slack implements ThreadProvider {
  readonly #door: Door;
  readonly #timing: Timing;
  #login: Pair | null = null;
  #me = "";
  #refused: Pair | null = null;
  #names = new Map<string, string>();
  #roots = new Map<string, string>();
  #placed = new Set<string>();
  #running = false;
  #known = new Set<string>();
  #behind = new Set<string>();
  #pending = new Map<string, number>();
  #queue: Promise<void> = Promise.resolve();
  #socket: WebSocket | null = null;
  #live = false;
  #heardAt = 0;
  #pings = 0;
  #openedAt = 0;
  #failures = 0;
  #nextTry = 0;
  #savedAt = 0;
  #said = "";
  #timer: ReturnType<typeof setInterval> | null = null;
  #retryTimer: ReturnType<typeof setTimeout> | null = null;
  #stepping: Promise<void> | null = null;
  #again = false;

  constructor(door: Door, timing: Partial<Timing> = {}) {
    this.#door = door;
    this.#timing = { ...TIMING, ...timing };
  }

  get connected() {
    return this.#live;
  }

  start() {
    this.#running = true;
    this.#timer = setInterval(() => this.#beat(), this.#timing.tick);
    this.#timer.unref();
    this.look();
  }

  async stop() {
    this.#running = false;
    if (this.#timer) clearInterval(this.#timer);
    if (this.#retryTimer) clearTimeout(this.#retryTimer);
    await this.#stepping;
    await this.#queue;
    if (this.#live) await this.#advance(true);
    this.#close();
  }

  renewed() {
    this.#login = null;
    this.#refused = null;
    this.#nextTry = 0;
    this.#close();
    this.look();
  }

  look() {
    if (!this.#running) return;
    if (this.#stepping) {
      this.#again = true;
      return;
    }
    this.#stepping = this.#step().catch((error) => this.#log((error as Error).message)).finally(() => {
      this.#stepping = null;
      if (!this.#again) return;
      this.#again = false;
      this.look();
    });
  }

  idOf(given: string) {
    return idFrom(given, this.#site());
  }

  linkOf(id: string) {
    const { channel, ts } = partsOf(id);
    return this.#site() ? `${this.#site()}/archives/${channel}${ts ? `/p${ts.replace(".", "")}` : ""}` : "";
  }

  async attach(id: string): Promise<string> {
    const { channel, ts } = partsOf(id);
    let found = id;
    try {
      const c = (await this.#call("conversations.info", { channel })).channel;
      if (!c.is_im && !c.is_mpim && !c.is_member) throw this.#door.refuse(`You are not in #${c.name}, and Slack sends only the messages of the channels you are in: join it, then attach the link again.`);
      if (ts) {
        const root = (await this.#call("conversations.replies", { channel, ts, limit: "1" })).messages?.[0] as Message | undefined;
        if (!root) throw new SlackError("conversations.replies", "thread_not_found");
        found = `slack:${channel}:${root.thread_ts ?? root.ts ?? ts}`;
      }
    } catch (error) {
      if (error instanceof SignedOut) throw this.#door.refuse(`Slack is not reachable with desk’s login: ${error.message}. Renew the session slack.tokenCommand and slack.cookieCommand print, then attach the link again.`);
      if (error instanceof SlackError && GONE.has(error.code)) throw this.#door.refuse(`Slack shows no such conversation to your login (${error.code}): check the link.`);
      throw error;
    }
    if (!(await this.#door.followed()).some((t) => t.id === found)) await this.#mark({ [found]: seconds() });
    return found;
  }

  async read(id: string): Promise<Said[]> {
    await this.#signIn();
    const { channel, ts } = partsOf(id);
    if (ts) {
      const all = (await this.#replies(channel, ts)).filter(keeps);
      const shown = all.length > WHOLE ? [all[0], ...all.slice(1 - WHOLE)] : all;
      return Promise.all(shown.map((m) => this.#asSaid(m)));
    }
    const answer = await this.#call("conversations.history", { channel, limit: String(CHANNEL_WHOLE) });
    const out: Said[] = [];
    for (const root of (answer.messages as Message[]).filter(keeps).sort(byTime)) {
      out.push(await this.#asSaid(root));
      if (!root.reply_count || (root.thread_ts && root.thread_ts !== root.ts)) continue;
      for (const reply of (await this.#replies(channel, root.ts!)).filter((m) => keeps(m) && m.ts !== root.ts)) {
        const said = await this.#asSaid(reply);
        out.push({ ...said, who: `↳ ${said.who}` });
      }
    }
    return out;
  }

  async summarize(id: string): Promise<ThreadSummary> {
    await this.#signIn();
    const { channel, ts } = partsOf(id), place = await this.#placeOf(channel);
    return ts ? { title: (await this.#rootOf(channel, ts)) || place, name: place } : { title: place, name: place.startsWith("#") ? "whole channel" : "every message" };
  }

  #site() {
    return this.#door.setting("site").replace(/\/+$/, "");
  }

  #log(what: string) {
    if (what === this.#said) return;
    this.#said = what;
    console.log(`slack: ${what}`);
  }

  async #print(name: "tokenCommand" | "cookieCommand"): Promise<string> {
    const command = this.#door.setting(name);
    if (!command || !this.#site()) throw new Error("Slack is not set up: set slack.site, slack.tokenCommand and slack.cookieCommand in desk’s settings.json");
    try {
      return (await promisify(execFile)("sh", ["-c", command], { timeout: 30_000 })).stdout.trim();
    } catch {
      throw new Error(`the command in slack.${name} failed`);
    }
  }

  async #signIn() {
    if (this.#login) return;
    const token = await this.#print("tokenCommand"), cookie = `d=${(await this.#print("cookieCommand")).replace(/^d=/, "")}`;
    if (this.#refused?.token === token && this.#refused.cookie === cookie) throw new SignedOut("the login has ended");
    const answer = await this.#ask({ token, cookie }, "auth.test", {});
    this.#me = String(answer.user_id);
    this.#login = { token, cookie };
  }

  async #ask(pair: Pair, method: string, params: Record<string, string>): Promise<Answer> {
    for (let tries = 0; ; tries++) {
      const r = await fetch(`${this.#site()}/api/${method}`, {
        method: "POST", body: new URLSearchParams({ token: pair.token, ...params }),
        headers: { cookie: pair.cookie, "user-agent": UA }, signal: AbortSignal.timeout(30_000),
      });
      if (r.status === 429 && tries < 2) {
        await sleep(Math.min(Number(r.headers.get("retry-after")) || 1, 60) * 1000);
        continue;
      }
      if (!r.ok) throw new Error(`${method}: Slack answered ${r.status}`);
      const answer = (await r.json()) as Answer;
      if (answer.ok) return answer;
      const code = String(answer.error);
      if (!SIGNED_OUT.has(code)) throw new SlackError(method, code);
      this.#refused = { token: pair.token, cookie: pair.cookie };
      if (this.#login?.token === pair.token && this.#login.cookie === pair.cookie) this.#login = null;
      throw new SignedOut(`${method}: ${code}`);
    }
  }

  async #call(method: string, params: Record<string, string> = {}): Promise<Answer> {
    try {
      await this.#signIn();
      try {
        return await this.#ask(this.#login!, method, params);
      } catch (error) {
        if (!(error instanceof SignedOut)) throw error;
        await this.#signIn();
        return await this.#ask(this.#login!, method, params);
      }
    } catch (error) {
      if (error instanceof SignedOut) this.#close();
      throw error;
    }
  }

  async #asked(method: string, params: Record<string, string>): Promise<Answer | null> {
    try {
      return await this.#call(method, params);
    } catch (error) {
      if (error instanceof SlackError) return null;
      throw error;
    }
  }

  async #placeOf(channel: string): Promise<string> {
    const places = this.#door.state.get<Record<string, string>>("places", {})!;
    if (places[channel] && this.#placed.has(channel)) return places[channel];
    const c = (await this.#asked("conversations.info", { channel }))?.channel;
    if (!c) return places[channel] ?? "a conversation";
    this.#placed.add(channel);
    let place = `#${c.name}`;
    if (c.is_im) place = `DM with ${await this.#nameOf(c.user)}`;
    else if (String(c.name).startsWith("mpdm-")) place = `group DM ${String(c.name).replace(/^mpdm-/, "").replace(/-\d+$/, "").split("--").join(", ")}`;
    await this.#door.state.update("places", { ...this.#door.state.get<Record<string, string>>("places", {}), [channel]: place });
    return place;
  }

  async #nameOf(user: string): Promise<string> {
    const known = this.#names.get(user);
    if (known) return known;
    const u = (await this.#asked("users.info", { user }))?.user;
    const name = String(u?.profile?.display_name || u?.real_name || u?.name || user);
    this.#names.set(user, name);
    return name;
  }

  async #whoOf(m: Message): Promise<string> {
    const app = m.username || m.bot_profile?.name;
    if (app) return app;
    if (m.user) return this.#nameOf(m.user);
    return "an app";
  }

  async #plain(text: string): Promise<string> {
    const ids = [...new Set([...text.matchAll(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g)].map((m) => m[1]))];
    const named = new Map(await Promise.all(ids.map(async (id) => [id, await this.#nameOf(id)] as const)));
    return text
      .replace(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g, (_, id: string) => `@${named.get(id)}`)
      .replace(/<#[CG][A-Z0-9]+\|([^>]*)>/g, "#$1")
      .replace(/<!subteam\^[A-Z0-9]+\|([^>]*)>/g, "$1")
      .replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g, "@$1")
      .replace(/<([^|>]+)\|([^>]+)>/g, (_, url: string, label: string) => (label === url ? url : `${label} (${url})`))
      .replace(/<([^>]+)>/g, "$1")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  }

  async #textOf(m: Message): Promise<string> {
    const files = m.files?.map((f) => `[file: ${f.title || f.name || "unnamed"}]`).join(" ") ?? "";
    return clip([await this.#plain(rawOf(m)), files].filter(Boolean).join("\n") || "(no text)", LONG);
  }

  async #asSaid(m: Message): Promise<Said> {
    const who = await this.#whoOf(m);
    return { who: m.user === this.#me ? `${who} (the user)` : who, at: Number(m.ts), text: await this.#textOf(m) };
  }

  async #rootOf(channel: string, ts: string): Promise<string> {
    const key = `${channel}:${ts}`, known = this.#roots.get(key);
    if (known !== undefined) return known;
    const root = (await this.#asked("conversations.replies", { channel, ts, limit: "1" }))?.messages?.[0] as Message | undefined;
    const said = root ? clip((await this.#plain(rawOf(root))).split("\n").find((line) => line.trim())?.trim() ?? "", EXCERPT) : "";
    this.#roots.set(key, said);
    return said;
  }

  async #replies(channel: string, ts: string, oldest?: number): Promise<Message[]> {
    return this.#paged("conversations.replies", { channel, ts, ...(oldest ? { oldest: String(oldest) } : {}) });
  }

  async #paged(method: string, params: Record<string, string>): Promise<Message[]> {
    const out: Message[] = [];
    let cursor = "";
    do {
      const answer = await this.#call(method, { ...params, limit: String(PAGE), ...(cursor ? { cursor } : {}) });
      out.push(...(answer.messages as Message[]));
      cursor = answer.response_metadata?.next_cursor || "";
    } while (cursor);
    return out.sort(byTime);
  }

  #threadFor(m: Message): string | null {
    if (!m.channel || !m.ts) return null;
    const channel = `slack:${m.channel}`, thread = `${channel}:${m.thread_ts ?? m.ts}`;
    return this.#known.has(thread) ? thread : this.#known.has(channel) ? channel : null;
  }

  #take(m: Message) {
    const id = this.#threadFor(m);
    if (!id || !keeps(m)) return;
    this.#pending.set(id, (this.#pending.get(id) ?? 0) + 1);
    this.#queue = this.#queue.then(() => this.#store(id, m as Sent)).catch((error) => {
      this.#log(`a message was not stored, and is read again: ${(error as Error).message}`);
      if (this.#known.has(id)) this.#behind.add(id);
    }).finally(() => this.#pending.set(id, this.#pending.get(id)! - 1));
  }

  async #store(id: string, m: Sent) {
    const reply = m.thread_ts && m.thread_ts !== m.ts ? m.thread_ts : null;
    const inChannel = reply && !partsOf(id).ts ? await this.#rootOf(m.channel, reply) : "";
    const text = await this.#textOf(m);
    await this.#door.add({
      id: `slack:${m.channel}:${m.ts}`, thread: id, place: await this.#placeOf(m.channel), who: await this.#whoOf(m),
      text: inChannel ? `${text}\n(a reply under “${inChannel}”)` : text,
      link: `${this.#site()}/archives/${m.channel}/p${m.ts.replace(".", "")}${reply ? `?thread_ts=${reply}&cid=${m.channel}` : ""}`,
      at: Number(m.ts), mine: m.user === this.#me,
    });
  }

  async #step() {
    const all = await this.#door.followed();
    const listening = new Set(all.filter((t) => t.listen).map((t) => t.id));
    for (const id of listening) if (!this.#known.has(id)) this.#behind.add(id);
    for (const id of this.#behind) if (!listening.has(id)) this.#behind.delete(id);
    this.#known = listening;
    await this.#forget(new Set(all.map((t) => t.id)));
    if (!listening.size) return this.#close();
    if (!this.#socket && Date.now() >= this.#nextTry) await this.#connect();
    await this.#tell(all.filter((t) => t.awake).map((t) => t.id));
    if (!this.#live) return;
    for (const id of [...this.#behind]) await this.#readBack(id);
    await this.#queue;
    await this.#advance();
  }

  #beat() {
    const ws = this.#socket;
    if (ws && this.#live) {
      if (Date.now() - this.#heardAt > this.#timing.quiet) ws.terminate();
      else if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: ++this.#pings, type: "ping" }));
    }
    this.look();
  }

  #close() {
    const ws = this.#socket;
    this.#socket = null;
    this.#live = false;
    ws?.terminate();
  }

  #later(wait: number) {
    this.#nextTry = Date.now() + wait;
    if (this.#retryTimer) clearTimeout(this.#retryTimer);
    this.#retryTimer = setTimeout(() => this.look(), wait);
    this.#retryTimer.unref();
  }

  async #connect() {
    try {
      await this.#signIn();
      await this.#open((await this.#call("rtm.connect")).url);
    } catch (error) {
      if (error instanceof SignedOut) {
        if (!this.#ended()) await this.#door.state.update("ended", { at: seconds(), told: null } satisfies Ended);
        this.#log(`the login ended, ${error.message}`);
        return this.#later(this.#timing.retrySignIn);
      }
      this.#log(`not connected, ${(error as Error).message}`);
      this.#later(Math.min(this.#timing.retry * 2 ** this.#failures++, this.#timing.retryMost));
    }
  }

  async #open(url: string) {
    const ws = new WebSocket(url, { headers: { cookie: this.#login!.cookie, "user-agent": UA } });
    this.#socket = ws;
    await new Promise<void>((resolve, reject) => {
      const late = setTimeout(() => ws.terminate(), this.#timing.hello);
      ws.on("message", (data) => {
        if (this.#socket !== ws) return;
        this.#heardAt = Date.now();
        let m: Message;
        try {
          m = JSON.parse(String(data)) as Message;
        } catch {
          return;
        }
        if (m.type === "message") this.#take(m);
        else if (m.type === "goodbye") ws.close();
        else if (m.type === "hello") {
          clearTimeout(late);
          this.#live = true;
          this.#openedAt = Date.now();
          this.#behind = new Set(this.#known);
          this.#log(`connected, listening for ${this.#known.size}`);
          resolve();
        }
      });
      ws.on("error", () => {});
      ws.on("close", (code) => {
        clearTimeout(late);
        reject(new Error(`the socket closed (${code})`));
        if (this.#socket !== ws) return;
        const was = this.#live;
        this.#socket = null;
        this.#live = false;
        if (!was || !this.#running) return;
        if (Date.now() - this.#openedAt > this.#timing.retryMost) this.#failures = 0;
        this.#log(`the socket closed (${code})`);
        this.#later(Math.min(this.#timing.retry * 2 ** this.#failures++, this.#timing.retryMost));
      });
    });
    if (this.#ended()) await this.#door.state.update("ended", null);
  }

  #ended() {
    return this.#door.state.get<Ended | null>("ended", null) ?? null;
  }

  async #tell(awake: string[]) {
    const ended = this.#ended();
    if (!ended || !awake.length) return;
    const told = ended.told && awake.includes(ended.told) ? ended.told : awake[0];
    if (told !== ended.told) await this.#door.state.update("ended", { ...ended, told } satisfies Ended);
    await this.#door.add({
      id: `slack:login:${Math.floor(ended.at)}:${told}`, thread: told, link: this.linkOf(told), at: ended.at, who: "desk",
      place: this.#door.state.get<Record<string, string>>("places", {})![partsOf(told).channel] ?? "Slack",
      text: "Slack ended the login desk follows its threads with, so no new message of any followed Slack thread reaches desk until the session that slack.tokenCommand and slack.cookieCommand print is renewed. desk then reads back what it missed.",
    });
  }

  #marks() {
    return this.#door.state.get<Record<string, number>>("marks", {})!;
  }

  async #mark(marks: Record<string, number>) {
    await this.#door.state.update("marks", { ...this.#marks(), ...marks });
  }

  async #forget(followed: Set<string>) {
    const marks = this.#marks(), stale = Object.keys(marks).filter((id) => !followed.has(id) && marks[id] < seconds() - BACK);
    if (stale.length) await this.#door.state.update("marks", Object.fromEntries(Object.entries(marks).filter(([id]) => !stale.includes(id))));
  }

  async #readBack(id: string) {
    const { channel, ts } = partsOf(id);
    if (this.#marks()[id] === undefined) await this.#mark({ [id]: seconds() });
    const from = Math.max(this.#marks()[id], seconds() - BACK) - OVERLAP;
    try {
      const missed = ts ? await this.#replies(channel, ts, from) : await this.#missedIn(channel, from);
      this.#behind.delete(id);
      for (const m of missed) if (Number(m.ts) > from) this.#take({ ...m, channel });
    } catch (error) {
      if (error instanceof SlackError && GONE.has(error.code)) this.#behind.delete(id);
      this.#log(`reading back a followed ${ts ? "thread" : "channel"}, ${(error as Error).message}`);
    }
  }

  async #missedIn(channel: string, from: number): Promise<Message[]> {
    const out: Message[] = [];
    for (const m of await this.#paged("conversations.history", { channel, oldest: String(from - BACK) })) {
      out.push(m);
      if (m.reply_count && Number(m.latest_reply) > from) out.push(...(await this.#replies(channel, m.ts!, from)));
    }
    return out;
  }

  async #advance(now = false) {
    const upTo = this.#heardAt / 1000, marks = this.#marks();
    const moved = [...this.#known].filter((id) => !this.#behind.has(id) && !this.#pending.get(id) && !(marks[id] >= upTo));
    if (!moved.length || (!now && Date.now() - this.#savedAt < this.#timing.save && !moved.some((id) => marks[id] === undefined))) return;
    this.#savedAt = Date.now();
    await this.#mark(Object.fromEntries(moved.map((id) => [id, upTo])));
  }
}
