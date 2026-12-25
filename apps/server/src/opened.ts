import * as chats from "./chats.ts";
import { CONNECT } from "./config.ts";
import * as github from "./github.ts";
import { touchedBy, type Opening } from "./touched.ts";
import * as turns from "./turns.ts";

const WAIT = 3600;

type Lookup = (call: Opening) => Promise<string[]>;
const none: Lookup = async () => [];

const waiting = new Map<string, Opening[]>();
const looked = new Map<string, number>();

export async function followOpened(session: string, since: number, lookup: Lookup = CONNECT ? github.openedBy : none): Promise<string[]> {
  const own = chats.found(session);
  const lead = own?.lead ? chats.found(own.lead) : own;
  if (!lead || lead.deleted) return [];
  const calls = new Map([...(waiting.get(session) ?? []), ...(await touchedBy(session)).opened.filter((o) => o.at >= since)].map((o) => [o.id, o]));
  const pulls = new Set<string>(), left: Opening[] = [];
  for (const call of calls.values()) {
    const links = call.stack || !call.links.length ? [...call.links, ...(await lookup(call))] : call.links;
    const found = links.map(github.idOf).filter((p) => p !== null);
    for (const pull of found) pulls.add(pull);
    if (!found.length && call.from > Date.now() / 1000 - WAIT) left.push(call);
  }
  if (left.length) waiting.set(session, left);
  else waiting.delete(session);
  const followed: string[] = [];
  for (const pull of pulls) {
    if (chats.follower(pull)) continue;
    await chats.follow(lead.id, pull);
    followed.push(pull);
  }
  return followed;
}

export function start() {
  turns.onChange((_sessions, ended) => {
    for (const session of ended) {
      const since = looked.get(session) ?? turns.prompted(session) ?? Date.now() / 1000 - WAIT;
      looked.set(session, Date.now() / 1000);
      void followOpened(session, since).catch((error) => console.error(`desk: following the pull requests ${session} opened: ${error.message}`));
    }
  });
}
