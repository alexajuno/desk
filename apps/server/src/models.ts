// The model and effort each session runs on, which the composer's chip shows and changes. A session's pick is kept in
// the session_models table, by session id, so it holds when the host starts the session again. The chat desk starts for
// an agent starts on the model and effort its file names, if it does, and keeps them as its pick. Any other new chat
// has no pick and starts on what Claude Code gives it under the user's settings.json, whose `model` desk updates when
// the user switches the model (remember), as Claude Code's own /model does, and whose effort Claude Code itself saves
// for the model when desk passes it on (host.ts, settings).
//
// The models, and the effort Claude Code gives each under the user's settings, come from Claude Code itself, asked by
// one started only for the question, with no message, no hooks and no transcript, so it costs nothing and leaves no
// trace. desk asks it here rather than in the session host, which may still run older code, and keeps the answers, with
// each session's context, so the menu never waits on one.
import { statSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { query, type ModelInfo, type Query, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import * as agy from "./agy.ts";
import { HOME, TEST } from "./config.ts";
import * as db from "./db.ts";
import { sql } from "./db.ts";
import * as hosted from "./hosted.ts";
import { run, which } from "./proc.ts";
import * as transcript from "./transcript.ts";
import * as turns from "./turns.ts";
import { EFFORTS, type Effort } from "./settings.ts";

export interface Pick {
  model?: string;
  effort?: Effort;
}

// What the chip shows: the model's value and name, and the effort, "" when Claude Code's default is unknown.
export interface Shown {
  model: string;
  name: string;
  effort: string;
}

export interface Model {
  value: string;
  name: string;
  efforts: string[]; // none for a model without effort levels, such as Haiku
  effort: string;
}

// --- the picks -----------------------------------------------------------------------------------------------------

// What the table holds, kept here as well, since the chip and the sidebar ask for every session they show.
let picks: Record<string, Pick> = {};

const fit = (pick: Pick): Pick => ({ ...(typeof pick.model === "string" && { model: pick.model }), ...(EFFORTS.includes(pick.effort!) && { effort: pick.effort }) });

// Read the picks, once, as desk starts.
export async function open() {
  const rows = (await sql().query<{ session: string; model: string | null; effort: Effort | null }>("select * from session_models")).rows;
  picks = Object.fromEntries(rows.map((r) => [r.session, fit({ model: r.model ?? undefined, effort: r.effort ?? undefined })]));
  await listen();
}

export const pickOf = (session: string): Pick => picks[session] ?? {};

// The model the user switches to becomes the default of every new session, as Claude Code's own /model does: it goes into
// the user's settings.json as `model`, which Claude Code reads as each session starts. desk keeps no copy. The SDK has no
// call to write it (updateSettings takes only the effort), so desk edits the file itself, whole, into a new file put in
// its place, keeping everything else in it. A test desk leaves the user's file alone, unless DESK_CLAUDE_SETTINGS names
// another.
const SETTINGS = process.env.DESK_CLAUDE_SETTINGS ?? (TEST ? "" : join(HOME, ".claude", "settings.json"));

async function remember(model: string) {
  if (!SETTINGS) return;
  const file = JSON.parse(await readFile(SETTINGS, "utf8")) as Record<string, unknown>; // one that does not read is left alone
  if (file.model === model) return;
  await writeFile(`${SETTINGS}.desk`, `${JSON.stringify({ ...file, model }, null, 2)}\n`);
  await rename(`${SETTINGS}.desk`, SETTINGS);
}

async function rememberEffort(model: string, effort: Effort) {
  const listed = entryOf(model)?.value ?? model;
  if (!SETTINGS || effort === "max" || told?.efforts?.[listed] === effort) return;
  await ask(async (q) => {
    await q.applyFlagSettings({ model: listed });
    await q.updateSettings("userSettings", { effortLevel: effort });
  });
  if (told?.efforts) told.efforts[listed] = effort;
}

let saving: Promise<void> = Promise.resolve();
const inTurn = (what: string, work: () => Promise<void>) =>
  (saving = saving.then(work).catch((e: Error) => console.error(`desk: the ${what} is not saved as the default: ${e.message}`)));

export const keep = (session: string, pick: Pick) => save(session, { ...picks[session], ...fit(pick) });

// Kept here before the table, so that a pick made while this one is written, such as /effort right after /model, adds
// to it rather than to the one before.
async function save(session: string, pick: Pick) {
  const { model = null, effort = null } = pick;
  picks = { ...picks, [session]: fit(pick) };
  await db.write((tx) => tx.query(`insert into session_models values ($1, $2, $3)
    on conflict (session) do update set model = excluded.model, effort = excluded.effort`, [session, model, effort]));
}

// A /model or /effort typed in the session itself, as Claude Code ran it (transcript.ts, commandRun): kept as the
// chip's picks are, so the chip shows it and the host starts the session again on it. Only what Claude Code says it set
// counts, as 2.1.285 words it: "Set model to `Sonnet 5.5`", "Set effort level to low", and "Effort level set to auto",
// the model's own, which drops the effort picked. "Model 'x' not found" leaves the pick as it was.
export async function ran(session: string, run: { command: string; args: string; said: string }) {
  const arg = run.args.toLowerCase(); // Claude Code takes /model Sonnet and /effort HIGH
  const onAgy = agy.isAgyModel(pickOf(session).model) || transcript.isAgy(session);
  if (run.command === "model" && arg && run.said.startsWith("Set model to")) {
    await keep(session, { model: arg });
    if (!onAgy && !agy.isAgyModel(arg)) await inTurn("model", () => remember(arg));
  }
  else if (run.command === "effort" && run.said.startsWith("Set effort level to")) await keep(session, { effort: arg as Effort });
  else if (run.command === "effort" && run.said.startsWith("Effort level set to auto")) await save(session, { ...pickOf(session), effort: undefined });
}

// A model as the chip names it, with the efforts it takes and the one Claude Code gives it; with none named, the one a new
// session starts on. A model Claude Code no longer lists, which a resumed session may run on, is offered every effort.
export async function describe(named?: string): Promise<Shown & { efforts: string[] }> {
  if (agy.isAgyModel(named)) {
    const known = agy.knownModels();
    const split = agy.splitCliModel(named!);
    const entry = known.find((m) => m.value === split.model) ?? (await agy.fetchModels()).find((m) => m.value === split.model);
    if (entry) return { model: entry.value, name: entry.name, effort: split.effort || entry.effort, efforts: entry.efforts };
    return { model: split.model, name: split.model.slice(agy.AGY_PREFIX.length), effort: split.effort || "high", efforts: [...agy.AGY_EFFORTS] };
  }
  await all().catch(() => {});
  const { model, effort } = startsOn(named), entry = entryOf(model);
  return { model, name: nameOf(model), effort, efforts: entry ? entry.supportedEffortLevels ?? [] : [...EFFORTS] };
}


// Pick the session's model or effort. A session the host holds takes it from its next request, the turn running now
// included; one it does not takes it when the host starts it again.
export async function change(session: string, pick: Pick): Promise<string> {
  if (pick.effort !== undefined && !EFFORTS.includes(pick.effort)) throw new Error(`Effort is one of ${EFFORTS.join(", ")}.`);
  const hasTranscript = Boolean(transcript.pathOf(session));
  const wasAgy = transcript.isAgy(session) || agy.isAgyModel(pickOf(session).model);
  const targetAgy = pick.model !== undefined ? agy.isAgyModel(pick.model) : wasAgy;

  if (hasTranscript && pick.model !== undefined && transcript.isAgy(session) !== targetAgy) {
    throw new Error("Start a new chat to switch between Claude and agy.");
  }

  if (targetAgy) {
    let model = pick.model ?? pickOf(session).model;
    const known = agy.knownModels();
    const agyList = known.length ? known : await agy.fetchModels();
    if (pick.model !== undefined) {
      const split = agy.splitCliModel(pick.model);
      const found = agyList.find((m) => m.value === split.model) ?? (await agy.fetchModels(true)).find((m) => m.value === split.model);
      if (!found) throw new Error(`agy has no model ${pick.model}.`);
      model = found.value;
      const effort = pick.effort ?? (split.effort || found.effort || undefined);
      await keep(session, { model, ...(effort ? { effort: effort as Effort } : {}) });
    } else {
      await keep(session, pick);
    }
    const nowPick = pickOf(session);
    const row = await hosted.holds(session);
    if (row) {
      try {
        await hosted.settings(session, nowPick);
        return await hosted.runs(session).then((now) => now.effort ?? "", () => nowPick.effort ?? "");
      } catch {
        if (!row.working) await hosted.close(session).catch(() => {});
      }
    }
    return nowPick.effort ?? "";
  }

  const lists = (models?: ModelInfo[]) => models?.some((m) => m.value === pick.model);
  if (pick.model !== undefined && !lists(told?.models) && !lists(await all())) throw new Error(`Claude Code has no model ${pick.model}.`);
  await keep(session, pick);
  const { model, effort } = pick;
  if (model) void inTurn("model", () => remember(model));
  const row = await hosted.holds(session), on = pickOf(session).model ?? transcript.lastModel(session) ?? startsOn().model;
  const starts = () => pickOf(session).effort ?? startsOn(on).effort;
  if (!row) {
    if (effort) void inTurn("effort", () => rememberEffort(on, effort));
    return starts();
  }
  await saving;
  try {
    await hosted.settings(session, pick);
  } catch {
    // A host of older code has no such call: an idle session is closed, and its next message starts it again with the
    // pick. One at work keeps its model until then.
    if (!row.working) await hosted.close(session).catch(() => {});
    return starts();
  }
  return hosted.runs(session).then((now) => now.effort ?? "", starts);
}

// --- what Claude Code said -------------------------------------------------------------------------------------------
// The chip's menu opens at once, with what desk last heard (the user, 20 Oct: "make sure they don't take seconds to
// press that button", and "the number of usage flipping won't be much, so it needs not to be exact. we prioritize
// speed here"). Claude Code's list of models is kept in meta, as 'claude models', and each session's context on its
// sessions row, and asked again only in the background, never while the menu waits: on 20 Oct the usage, asked on every
// open a minute after the last, held the menu up 2 to 4 s while a Claude Code started only for it.

const counted = new Map<string, { value: Context; at: number }>(); // each session's context, at in ms
const counters = new Set<(session: string) => void>();

// Told each time desk has a new count of a session's context.
export const onCounted = (fn: (session: string) => void) => { counters.add(fn); };

async function keepCount(session: string, value: Context) {
  const at = Date.now();
  counted.set(session, { value, at });
  for (const fn of counters) fn(session);
  await db.write((tx) => tx.query(`insert into sessions (id, context_tokens, context_max, context_parts, context_at, updated) values ($1, $2, $3, $4, $5, $5)
    on conflict (id) do update set context_tokens = excluded.context_tokens, context_max = excluded.context_max,
    context_parts = excluded.context_parts, context_at = excluded.context_at`,
    [session, value.tokens, value.max, { parts: value.parts ?? [], buffer: value.buffer ?? 0, window: value.window, compactsAt: value.compactsAt }, at / 1000]));
}

const keepList = (told: Told) =>
  db.write((tx) => tx.query("insert into meta values ('claude models', $1) on conflict (name) do update set value = excluded.value",
    [JSON.stringify(told)]));

const ANSWERS_IN = 30_000;

async function ask<T>(question: (q: Query) => Promise<T>): Promise<T> {
  const claude = which("claude");
  if (!claude) throw new Error("No claude on desk's PATH.");
  let wake = () => {};
  const silent = (async function* (): AsyncGenerator<SDKUserMessage> {
    await new Promise<void>((r) => (wake = r));
  })();
  const q = query({ prompt: silent, options: { cwd: HOME, persistSession: false, settings: { disableAllHooks: true }, strictMcpConfig: true, tools: [],
    pathToClaudeCodeExecutable: claude, env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "desk" } } });
  const late = setTimeout(() => q.close(), ANSWERS_IN);
  try {
    return await question(q);
  } finally {
    clearTimeout(late);
    q.close();
    wake();
  }
}

// --- the models ------------------------------------------------------------------------------------------------------
// What Claude Code says changes with its version, as an update leaves it, and with the user's settings: desk keeps what
// it said of both, and asks again when either changes.

// The model and effort a process of Claude Code sends with its next request. The SDK's Query has the call but types it not.
export interface Applied {
  model: string;
  effort: Effort | null; // null: it sends none
}

export const applied = async (q: Query) =>
  (await (q as Query & { getSettings(): Promise<{ applied: Applied }> }).getSettings()).applied;

interface Told {
  version: string;
  edited?: number; // the settings' mtime as it was asked; what desk kept before it asked for efforts has none of these
  models: ModelInfo[];
  fresh?: Applied; // a new session's
  efforts?: Record<string, Effort | null>; // by the model's value
}

let told: Told | null = null;
let listing: Promise<Told> | null = null;
let looked = 0; // ms, when desk last looked at Claude Code's version
const LOOK = 10 * 60_000; // ms between looks, each a `claude --version`, which answers in milliseconds

async function version(): Promise<string> {
  const claude = which("claude");
  if (!claude) return "";
  const ran = await run([claude, "--version"], { timeout: 10 });
  return ran.code ? "" : ran.stdout.trim();
}

const edited = () => statSync(join(HOME, ".claude", "settings.json"), { throwIfNoEntry: false })?.mtimeMs ?? 0;

function relist(): Promise<Told> {
  listing ??= (async () => {
    const by = { version: await version(), edited: edited() };
    if (told && told.version === by.version && told.edited === by.edited) return told;
    told = await ask(async (q) => {
      const models = await q.supportedModels(), fresh = await applied(q), efforts: Told["efforts"] = {};
      for (const { value } of models) {
        await q.applyFlagSettings({ model: value }); // setModel sends the API a request to check a model named by its id
        efforts[value] = (await applied(q)).effort;
      }
      return { ...by, models, fresh, efforts };
    });
    await keepList(told);
    return told;
  })().finally(() => (listing = null));
  return listing;
}

// What Claude Code said, as kept, at once; only a desk that never heard it, or whose user changed the settings since,
// waits for it, once.
async function all(): Promise<ModelInfo[]> {
  if (told?.edited !== edited()) {
    const now = await relist().catch((error) => {
      if (!told) throw error;
      console.error("desk: listing Claude Code's models", error);
      return told;
    });
    return now.models;
  }
  if (Date.now() - looked > LOOK) {
    looked = Date.now();
    void relist().catch((error) => console.error("desk: listing Claude Code's models", error));
  }
  return told.models;
}

// What Claude Code starts a session on when desk passes it nothing: the model named, such as the one a session resumes
// on, or else a new session's, and the effort it gives that model, "" when it has none or desk has not heard it.
function startsOn(named?: string): { model: string; effort: string } {
  if (!named) return { model: told?.fresh?.model ?? "default", effort: told?.fresh?.effort ?? "" };
  return { model: named, effort: told?.efforts?.[entryOf(named)?.value ?? ""] ?? "" };
}

const listedAs = (model: string) => told?.models.find((m) => m.value === model) ?? told?.models.find((m) => m.resolvedModel === model);

// The [1m] an alias may end in, as settings.json's opus[1m], asks for the long context and is on no model Claude Code lists.
const entryOf = (model: string) => listedAs(model) ?? listedAs(model.replace(/\[1m\]$/, ""));

// The model's name, as Claude Code's /model lists it; an alias desk has not looked up yet shows as itself.
function nameOf(model: string): string {
  if (!told) {
    void all().catch(() => {});
    return model === "default" ? "Default" : model.charAt(0).toUpperCase() + model.slice(1);
  }
  const found = entryOf(model);
  if (found?.value === "default") return told.models.find((m) => m.value !== "default" && m.resolvedModel === found.resolvedModel)?.displayName ?? found.displayName;
  return found?.displayName ?? model;
}

// The menu's models: the newest of each Claude family, followed by agy's grouped model families.
export async function menu(): Promise<Model[]> {
  const families = new Set<string>();
  const claude = (await all().catch(() => [] as ModelInfo[]))
    .filter((m) => m.value !== "default" && !families.has(m.displayName.split(" ")[0]) && families.add(m.displayName.split(" ")[0]))
    .map((m) => ({ value: m.value, name: m.displayName, efforts: m.supportedEffortLevels ?? [], effort: told?.efforts?.[m.value] ?? "" }));
  const agyModels = (await agy.fetchModels().catch(() => [])).map((m) => ({ value: m.value, name: m.name, efforts: m.efforts, effort: m.effort }));
  return [...claude, ...agyModels];
}

// --- the context -----------------------------------------------------------------------------------------------------
// How full each session's context is, as the host counts it (/context's count): asked after each turn ends, and kept,
// so the menu shows it at once, even for a session whose process has gone.

export interface Context {
  tokens: number;
  max: number;
  percent: number;
  parts?: { name: string; tokens: number }[];
  buffer?: number;
  window?: number;
  compactsAt?: number;
}

const counting = new Set<string>();

function recount(session: string) {
  if (counting.has(session)) return;
  counting.add(session);
  void hosted.context(session).then((c) => keepCount(session, c))
    .catch(() => {}) // no process holds it, so nothing changed since the last count
    .finally(() => counting.delete(session));
}

// The session's context as last counted, or null before any count; counted again in the background when a turn ran
// since, or runs now.
export function context(session: string): Context | null {
  const kept = counted.get(session), ended = turns.ended(session);
  if (!kept || turns.working(session) || (ended !== null && ended * 1000 > kept.at)) recount(session);
  return kept?.value ?? null;
}

// What the composer shows outright, beside Manual (the user, 31 Oct: "display the current context and weekly usage
// outright"): the session's context, as last counted; the 5 hours and the week moved to the status bar on 1 Nov. It
// counts nothing again itself, since the panels ask it again each time desk hears something new (live.ts), and a count
// asked from there would never end.
export function outright(session: string): { context: Context | null } {
  return { context: counted.get(session)?.value ?? null };
}

// --- start ----------------------------------------------------------------------------------------------------------

// What desk last heard, as it starts, then the host's word of each turn's end.
async function listen() {
  const rows = (await sql().query<{ id: string; tokens: number; max: number; parts: { parts: Context["parts"]; buffer: number; window?: number; compactsAt?: number } | null; at: number }>(
    "select id, context_tokens as tokens, context_max as max, context_parts as parts, context_at as at from sessions where context_at is not null")).rows;
  for (const r of rows) {
    const { parts, buffer, window, compactsAt } = r.parts ?? {};
    counted.set(r.id, { value: { tokens: r.tokens, max: r.max, percent: r.max ? Math.round((r.tokens / r.max) * 100) : 0, parts, buffer, window, compactsAt }, at: r.at * 1000 });
  }
  const kept = (await sql().query<{ value: string }>("select value from meta where name = 'claude models'")).rows[0]?.value;
  if (kept) told = JSON.parse(kept) as Told;
  void all().catch(() => {}); // looks at Claude Code's version now
  void agy.fetchModels().catch(() => {}); // warm agy's model list too
  turns.onChange((_sessions, ended, compacted) => { for (const session of [...ended, ...compacted]) recount(session); });
}
