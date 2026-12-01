// A place whose messages come into the Inbox through an extension (extensions.ts, api's inbox): what the extension
// answers desk with, and the handle desk gives it back. desk keeps the Inbox, the chats and the replies; the extension
// alone reaches the place.
import * as chats from "./chats.ts";
import { HttpError } from "./httperror.ts";
import * as logins from "./logins.ts";
import * as notices from "./notices.ts";

export type SourceId = "slack";
const NAMES: Record<SourceId, string> = { slack: "Slack" };

// A thread's message as a chat reads it.
export interface Said {
  who: string;
  at: number; // seconds
  text: string;
}

// A message as its thread's pane in the Inbox shows it.
export interface Shown {
  id: string; // as the message's own in the Inbox
  who: string;
  at: number;
  text: string; // its words, its files left to the cards
  link: string;
  mine: boolean;
  reactions: Reaction[];
  files: { name: string; kind: string; size: number | null; link: string }[];
}
export interface Reaction {
  name: string; // the place's, such as +1 or eyes, with ::skin-tone-2 after it for a tone
  count: number;
  mine: boolean;
  image?: string; // a custom emoji's picture
}

// What the extension answers desk with. Each throws when the place refuses.
export interface InboxProvider {
  thread(id: string): Promise<Said[]>; // the thread whole, oldest first
  messages(id: string): Promise<Shown[]>;
  post(thread: string, text: string, into: string): Promise<string>; // the user's reply; its link
  react(message: string, name: string, on: boolean): Promise<void>;
  emoji(): Promise<Record<string, string>>; // custom ones, by name, each its picture's address
  myName(): Promise<string>;
  channelOf(channel: string): Promise<{ kind: string; member: boolean }>;
  markRead(thread: string, shown: Set<string>, whole: boolean): Promise<void>;
}

// A message the extension brings in.
export interface InboxMessage {
  id: string; // <source>:…, the same each time the message comes
  thread: string;
  place: string; // #imagenhub, a DM, a group DM
  who: string;
  text: string;
  link: string;
  at: number; // seconds
  note?: string; // what the extension's own rules know of it
  dropped?: boolean; // kept, never shown
}

// A message added with no verdict yet, which the extension decides: one of a thread a chat follows is the chat's instead.
export interface InboxWaiting {
  id: string;
  place: string;
  who: string;
  text: string;
  at: number;
  note: string;
}

export interface InboxSource {
  add(message: InboxMessage): Promise<boolean>; // true when new
  waiting(): Promise<InboxWaiting[]>; // oldest first
  decide(id: string, passes: boolean): Promise<void>; // one that passes pops up; one that does not is never shown
  followed(): string[]; // the threads attached to a chat, which the extension reads from anywhere
  loginEnded(why: string): Promise<void>; // the Inbox says so, once
  loginHolds(): Promise<void>;
  dispose(): void;
}

const registered = new Map<SourceId, { owner: string; provider: InboxProvider; source: InboxSource }>();

export const get = (id: SourceId) => registered.get(id)?.provider;

export function need(id: SourceId): InboxProvider {
  const provider = get(id);
  if (!provider) throw new HttpError(409, `${NAMES[id]} is switched off on desk's Extensions tab.`);
  return provider;
}

export function register(owner: string, id: SourceId, provider: InboxProvider): InboxSource {
  if (registered.has(id)) throw new Error(`inbox source '${id}' already exists`);
  const on = () => registered.get(id)?.source === source;
  const source: InboxSource = {
    async add({ note, dropped, ...message }) {
      if (!on()) return false;
      return notices.add({ ...message, source: id, verdict: dropped ? "dropped" : null, why: note ?? "" });
    },
    async waiting() {
      return on() ? (await notices.unjudged(id)).map(({ id, place, who, text, at, why }) => ({ id, place, who, text, at, note: why })) : [];
    },
    async decide(message, passes) {
      if (on() && message.startsWith(`${id}:`)) await notices.judge(message, passes ? "now" : "dropped", "");
    },
    followed: () => [...chats.attached()].filter((t) => t.startsWith(`${id}:`)),
    async loginEnded(why) { if (on()) await logins.end(id, why); },
    async loginHolds() { if (on()) await logins.holds(id); },
    dispose() {
      if (!on()) return;
      registered.delete(id);
      void logins.holds(id).catch((e) => console.error(`desk: dropping ${id}'s login row`, e.message));
    },
  };
  registered.set(id, { owner, provider, source });
  return source;
}

export function disposeOf(owner: string) {
  for (const r of [...registered.values()]) if (r.owner === owner) r.source.dispose();
}
