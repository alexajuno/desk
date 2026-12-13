import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as agents from "./agents.ts";
import * as chats from "./chats.ts";
import { HOME } from "./config.ts";
import { fill, HANDED } from "./prompts.ts";
import * as transcript from "./transcript.ts";
import * as turns from "./turns.ts";

export class NoMate extends Error {}

export const NAME = /^[a-z0-9-]{1,30}$/;

const RESERVED = new Set(["lead"]);

export const nameProblem = (name: string): string | null =>
  !NAME.test(name) || RESERVED.has(name) ? `${name || "name"} is no teammate name: use 1 to 30 of a-z, 0-9 and -, and not lead.` : null;

export const FINAL_MAX = 4000;

export const clip = (text: string, max = FINAL_MAX) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export const whoIs = (me: Pick<chats.Chat, "lead" | "teammate">) => (me.lead ? `teammate ${me.teammate}` : "the lead");

export const finishedNote = (name: string, text: string | null) =>
  fill(HANDED, { who: `teammate ${name} finished`, note: clip(text?.trim() || "(no reply)") });

export async function send(session: string, to: string, message: string): Promise<void> {
  const me = chats.agentChatOf(session);
  if (!me || me.deleted) throw new NoMate("desk runs no such session.");
  const lead = me.lead ? chats.all().get(me.lead) : me;
  const mates = lead ? chats.teammatesOf(lead.id) : [];
  const target = to === "lead" ? (me.lead ? lead?.session : undefined) : mates.find((c) => c.teammate === to && c.id !== me.id)?.session;
  if (!target) throw new NoMate(`No teammate ${to} of the same lead.`);
  await agents.tell(target, fill(HANDED, { who: whoIs(me), note: message.trim() }));
}

const tilde = (path: string) => (path.startsWith(HOME) ? `~${path.slice(HOME.length)}` : path);

const ms = (seconds: number | null) => (seconds === null ? null : seconds * 1000);

function turnOf(session: string) {
  try {
    return transcript.turnOf(session);
  } catch {
    return null;
  }
}

export function list(leadSession: string) {
  const lead = chats.agentChatOf(leadSession);
  if (!lead) return [];
  return chats.teammatesOf(lead.id).map((c) => {
    const { working, step, steps, since } = turnNow(c);
    return { name: c.teammate!, chat: c.id, session: c.session, working, step, steps, since: since ?? Date.parse(c.created) };
  });
}

export function turnNow(c: chats.Chat) {
  const working = turns.working(c.session), prompted = ms(turns.prompted(c.session));
  const found = turnOf(c.session);
  const turn = found && (!working || !prompted || (found.began ?? 0) >= prompted - 5000) ? found : null;
  const here = c.cwd && c.cwd !== HOME ? tilde(c.cwd) : null;
  const step = turn?.step ?? null;
  return { working, step: step && here ? step.replace(` ${here}/`, " ") : step, steps: turn?.steps ?? 0, text: turn?.text ?? null,
    since: working ? turn?.began ?? prompted : ms(turns.ended(c.session)) };
}

export interface Task {
  id: string;
  subject: string;
  activeForm: string | null;
  status: string;
  owner: string | null;
  blockedBy: string[];
}

export function readTasks(dir: string): Task[] {
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => /^\d+\.json$/.test(n));
  } catch {
    return [];
  }
  const raw: Record<string, unknown>[] = [];
  for (const name of names) {
    try {
      const task = JSON.parse(readFileSync(join(dir, name), "utf8"));
      if (task && typeof task === "object" && task.id !== undefined && task.status !== "deleted") raw.push(task);
    } catch {
      continue;
    }
  }
  const text = (v: unknown) => (typeof v === "string" && v ? v : null);
  const status = new Map(raw.map((t) => [String(t.id), String(t.status ?? "pending")]));
  return raw.sort((a, b) => Number(a.id) - Number(b.id)).map((t) => ({
    id: String(t.id), subject: text(t.subject) ?? "", activeForm: text(t.activeForm), status: String(t.status ?? "pending"), owner: text(t.owner),
    blockedBy: (Array.isArray(t.blockedBy) ? t.blockedBy : []).map(String).filter((id) => status.has(id) && status.get(id) !== "completed"),
  }));
}

export function tasks(leadSession: string): Task[] {
  const lead = chats.agentChatOf(leadSession);
  return lead ? readTasks(join(HOME, ".claude", "tasks", lead.session)) : [];
}

const told = new Map<string, number>();

async function finished(session: string) {
  const mate = chats.chatOfSession(session);
  if (!mate?.lead || !mate.teammate || mate.deleted) return;
  const lead = chats.all().get(mate.lead);
  if (!lead?.session || lead.deleted) return;
  const ended = turns.ended(session);
  if (ended !== null && told.get(session) === ended) return;
  if (ended !== null) told.set(session, ended);
  let text = turnOf(session)?.text ?? null;
  if (!text) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    text = turnOf(session)?.text ?? null;
  }
  if (chats.chatOfSession(session)?.deleted) return;
  await agents.tell(lead.session, finishedNote(mate.teammate, text));
}

export function start() {
  turns.onChange((_sessions, ended) => {
    for (const session of ended) void finished(session).catch((error) => console.error(`desk: telling the lead of ${session}: ${error.message}`));
  });
}
