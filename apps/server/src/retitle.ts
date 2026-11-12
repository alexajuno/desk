// The chats company-watch opened before it named their sender, on 12 Nov, all titled "From company-watch" (pages.ts,
// chatTitle): each takes the sender company-watch sends now, its agent and what it was woken for, as "po · charge-byok",
// read from its first message ("You are woken for the project charge-byok"). Run once at start; none is left after.
// "currently there are a lot of \"From company-watch\" chat title" (the user, 12 Nov).
import { readFileSync } from "node:fs";
import * as chats from "./chats.ts";
import * as transcripts from "./transcript.ts";

const WOKEN = /You are woken for the (?:project |team )?([^\s(.]+)/;

export async function oldCompanyWatch(): Promise<number> {
  let done = 0;
  for (const kept of chats.all().values()) {
    if (kept.from !== "company-watch" || !kept.agent) continue;
    const subject = subjectOf(kept.session);
    if (!subject) continue;
    const chat = chats.load(kept.id);
    chat.from = `${chat.agent} · ${subject}`;
    await chats.save(chat);
    done++;
  }
  return done;
}

// What the chat's opening push woke its agent for: a project's or a team's slug, or "company".
function subjectOf(session: string): string | null {
  const path = transcripts.pathOf(session);
  if (!path) return null;
  const head = readFileSync(path, "utf8").slice(0, 20000);
  return head.match(WOKEN)?.[1] ?? null;
}
