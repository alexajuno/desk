import * as chats from "./chats.ts";
import * as store from "./issues.ts";
import * as threads from "./threads.ts";

export class NoLink extends Error {}

export const read = (given: string) => threads.idOf(given, true);

export async function add(slug: string, given: string): Promise<{ link: string; from: chats.Chat | null }> {
  const link = await read(given);
  await chats.startingOn(slug);
  const i = await store.load(slug), chat = chats.ofIssue(slug);
  let from: chats.Chat | null = null;
  if (chat && !chat.deleted) {
    ({ from } = await chats.follow(chat.id, link));
  } else if (!i.links?.includes(link)) {
    i.links = [...(i.links ?? []), link];
    await store.save(i);
  }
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
