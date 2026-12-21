import * as chats from "./chats.ts";
import { CONNECT } from "./config.ts";
import * as store from "./issues.ts";
import * as jira from "./jira.ts";
import { isThread } from "./links.ts";
import * as threads from "./threads.ts";

export class NoLink extends Error {}

export async function read(given: string): Promise<string> {
  const text = given.trim();
  const known = await threads.idOf(text, false).catch((error) => {
    if (error instanceof threads.Refused) return null;
    throw error;
  });
  if (known) return threads.idOf(text, true);
  const url = /^https?:\/\/\S+$/i.test(text) && URL.canParse(text) ? new URL(text) : null;
  if (!url) throw new threads.Refused("Give a link, such as a Jira ticket’s or a pull request’s, or a Jira ticket’s key.");
  return url.href;
}

export async function watch(link: string) {
  if (CONNECT && link.startsWith("jira:")) await jira.follow(link.slice("jira:".length));
}

export async function add(slug: string, given: string): Promise<{ link: string; from: chats.Chat | null }> {
  const link = await read(given);
  await chats.startingOn(slug);
  const i = await store.load(slug), chat = isThread(link) ? chats.ofIssue(slug) : null;
  let from: chats.Chat | null = null;
  if (chat && !chat.deleted) {
    const had = chat.threads?.includes(link);
    ({ from } = await chats.follow(chat.id, link));
    if (!had && store.CLOSED.has(i.state)) await chats.setSubscribed(chat.id, link, false);
  } else if (!i.links?.includes(link)) {
    i.links = [...(i.links ?? []), link];
    await store.save(i);
  }
  await watch(link);
  return { link, from };
}

export async function remove(slug: string, link: string) {
  await chats.startingOn(slug);
  const i = await store.load(slug), followers = chats.allOfIssue(slug).filter((c) => c.threads?.includes(link));
  if (!followers.length && !i.links?.includes(link)) throw new NoLink(`This issue has no thread ${link}.`);
  for (const chat of followers) await chats.letGo(chat.id, link);
  if (i.links?.includes(link)) {
    const rest = i.links.filter((l) => l !== link);
    i.links = rest.length ? rest : null;
    await store.save(i);
  }
}
