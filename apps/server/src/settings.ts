// desk's settings, kept as VS Code keeps its own: one settings.json that holds only what differs from the defaults, under
// VS Code's dotted names (FILE_NAMES), for the Settings page to change and for the user to edit by hand ("central
// settings.json would do", "then move the database to settings.json for desk i suppose?", the user, 29 Nov). desk reads
// it as it starts and again each time it changes, which the kernel tells desk (fs.watch), and a change from the page
// writes the file whole into a new file put in its place, keeping every name desk does not know. An extension's
// settings live in the same file, under its own names, which desk reads and writes for it (value, put, onChange;
// extensions.ts). Until 29 Nov the settings were rows of the settings table, which open() moves into the file once and
// empties; the table stays for a branch from before, read by nothing.
//
//     sub_issue_auto_close   a parent closed as Done or Dropped closes its open sub-issues the same way
//     parent_auto_close      the last open sub-issue closed closes its parent
//     chat_model             the model a new desk chat or issue session starts with, a Claude Code alias or model id such as opus
//     chat_effort            the effort it starts with: low, medium, high, xhigh or max
//     stash_back_on_send     what Ctrl S put away comes back into the composer as the next message is entered, as
//                            Claude Code's stash does; off, it waits in its chip for Ctrl S
//     test_slots             how many test desks run at once (pool.ts), from 1 to 4
//     command_details        whether the chat opens the fold of an agent's steps, its commands and what they printed;
//                            off, a fold shows its one line ("Ran 2 commands") until clicked
//
// Linear keeps the first two in Settings > Team > Workflow (linear.app/docs/parent-and-sub-issues#status-automation);
// desk has no teams, so they are Settings > Workflow. The sessions' three, the steps card and the stash are Settings > Preferences.
import { existsSync, readFileSync, watch } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { DATA_DIR, HOME, TEST } from "./config.ts";
import { sql } from "./db.ts";

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

export interface Settings {
  sub_issue_auto_close: boolean;
  parent_auto_close: boolean;
  chat_model: string;
  chat_effort: Effort;
  stash_back_on_send: boolean;
  test_slots: number;
  command_details: boolean;
}

// Sub-issue auto-close is on from the start, as the user asked for it (17 Oct); Parent auto-close is off, Linear's default.
// A chat starts on Opus at extra high effort, as every chat ran before the setting. The steps card starts collapsed, as
// the user asked with the setting ("set it to collapse by default", 1 Nov). One test desk runs at a time, as the user
// asked ("my machine's resource likely won't be able to handle that... likely just start at one", 2 Nov). The stash comes
// back on the next message, as Claude Code's does ("mirror claude's stash msg", 4 Nov). The chat shows its steps' commands open, as it
// always did (20 Oct); the setting is for hiding them ("a config in desk's chat to show/not show detail of commands", 9 Nov).
export const DEFAULTS: Settings = {
  sub_issue_auto_close: true, parent_auto_close: false, chat_model: "opus", chat_effort: "xhigh",
  stash_back_on_send: true, test_slots: 1, command_details: true,
};
export const MAX_SLOTS = 4;

const MODEL = /^[a-z0-9][a-z0-9.\-[\]]{0,79}$/; // an alias or a model id, such as sonnet or claude-opus-5-5[1m]

// Why the value is no good for the setting, or "" when it is.
function wrong(name: keyof Settings, value: unknown): string {
  if (typeof DEFAULTS[name] === "boolean") return typeof value === "boolean" ? "" : `${name} must be true or false.`;
  if (name === "chat_effort") return EFFORTS.includes(value as Effort) ? "" : `chat_effort must be one of ${EFFORTS.join(", ")}.`;
  if (name === "test_slots") return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_SLOTS ? "" : `test_slots must be a whole number from 1 to ${MAX_SLOTS}.`;
  return typeof value === "string" && MODEL.test(value) ? "" : `${name} must be a model's alias or id, such as opus or sonnet.`;
}

const known = (name: string): name is keyof Settings => name in DEFAULTS;

// Each setting's name in the file, VS Code's: the part of desk it belongs to, then the setting in camelCase.
const FILE_NAMES: Record<keyof Settings, string> = {
  chat_model: "chat.model", chat_effort: "chat.effort", command_details: "chat.commandDetails",
  stash_back_on_send: "composer.stashBackOnSend", sub_issue_auto_close: "issues.subIssueAutoClose",
  parent_auto_close: "issues.parentAutoClose", test_slots: "tests.slots",
};

// The user's file, as VS Code's sits in ~/.config/Code/User; a test desk keeps its own in its copy of the data, which
// the pool of test desks fills from the user's (pool.ts, copy), so that a test never writes the user's.
export const USER_FILE = join(HOME, ".config", "desk", "settings.json");
export const FILE = process.env.DESK_SETTINGS ?? (TEST ? join(DATA_DIR, "settings.json") : USER_FILE);
const SETTLE = 200; // ms the file's events must stop for before it is read again, as a save comes as a few of them

// The file's settings, kept here as well, since every save of an issue asks (issues.ts, autoClose), inside its write.
let held: Partial<Settings> = {};
let whole: Record<string, unknown> = {}; // the file as it last read, every name in it
let broken = ""; // why the file last failed to read, said once
const listeners: ((names: string[]) => void)[] = [];

// Whoever wants the names whose values changed, each time the file is read or written.
export const onChange = (listener: (names: string[]) => void) => void listeners.push(listener);

// The value a name has in the file, as it last read; undefined while the file leaves it out.
export const value = (name: string): unknown => whole[name];

function took(file: Record<string, unknown>) {
  const names = [...new Set([...Object.keys(whole), ...Object.keys(file)])].filter((n) => JSON.stringify(whole[n]) !== JSON.stringify(file[n]));
  whole = file;
  if (names.length) for (const listener of listeners) listener(names);
}

// The file as JSON, {} while there is none; throws when it does not read as an object.
function raw(): Record<string, unknown> {
  let text: string;
  try {
    text = readFileSync(FILE, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  const value = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("it is not a JSON object");
  return value;
}

// Read the file again; one that does not read keeps the settings it last gave, and a value that does not fit its
// setting is left out, so it has its default, each said in the log.
function read() {
  let file: Record<string, unknown>;
  try {
    file = raw();
    broken = "";
  } catch (error) {
    const why = (error as Error).message;
    if (why !== broken) console.error(`desk: ${FILE} does not read, keeping the last settings: ${why}`);
    broken = why;
    return;
  }
  const next: Partial<Settings> = {};
  for (const name of Object.keys(DEFAULTS) as (keyof Settings)[]) {
    const value = file[FILE_NAMES[name]];
    if (value === undefined) continue;
    const why = wrong(name, value);
    if (why) console.error(`desk: ${FILE}: ${FILE_NAMES[name]} is left at its default, since ${why}`);
    else Object.assign(next, { [name]: value });
  }
  held = next;
  took(file);
}

// Read the settings as desk starts, moving the settings table's rows into the file first if there is no file yet, and
// watch the file from then on.
export async function open() {
  if (!existsSync(FILE)) await moveRows();
  read();
  await mkdir(dirname(FILE), { recursive: true });
  let settling: NodeJS.Timeout | undefined;
  watch(dirname(FILE), (_, name) => {
    if (name !== basename(FILE)) return;
    clearTimeout(settling);
    settling = setTimeout(read, SETTLE);
  });
}

// The settings table's rows, written into a new file and taken out of the table, so that they move once.
async function moveRows() {
  const rows = (await sql().query<{ name: string; value: unknown }>("select name, value from settings")).rows;
  const kept = rows.filter((r) => known(r.name) && !wrong(r.name, r.value) && r.value !== DEFAULTS[r.name]);
  if (!kept.length) return;
  await save(Object.fromEntries(kept.map((r) => [FILE_NAMES[r.name as keyof Settings], r.value])));
  await sql().query("delete from settings");
}

async function save(file: Record<string, unknown>) {
  await mkdir(dirname(FILE), { recursive: true });
  await writeFile(`${FILE}.desk`, `${JSON.stringify(file, null, 2)}\n`);
  await rename(`${FILE}.desk`, FILE);
}

export const load = (): Settings => ({ ...DEFAULTS, ...held });

// Set the named settings; a name desk does not know, or a value that does not fit it, is refused with why. A setting
// set back to its default leaves the file, which holds only what differs from them; a file that does not read is
// refused rather than written over.
export async function set(changes: Record<string, unknown>): Promise<Settings> {
  for (const [name, value] of Object.entries(changes)) {
    if (!known(name)) throw new Error(`No setting ${name}. desk has: ${Object.keys(DEFAULTS).join(", ")}.`);
    const why = wrong(name, value);
    if (why) throw new Error(why);
  }
  const file = readable();
  for (const [name, value] of Object.entries(changes) as [keyof Settings, unknown][]) {
    if (value === DEFAULTS[name]) delete file[FILE_NAMES[name]];
    else file[FILE_NAMES[name]] = value;
  }
  await save(file);
  held = { ...held, ...changes };
  for (const [name, value] of Object.entries(changes) as [keyof Settings, unknown][]) if (value === DEFAULTS[name]) delete held[name];
  took(file);
  return load();
}

// Set one name in the file, as an extension's settings do, or take it out with undefined; the extension has checked
// the value (extensions.ts).
export async function put(name: string, value: unknown) {
  const file = readable();
  if (value === undefined) delete file[name];
  else file[name] = value;
  await save(file);
  took(file);
}

function readable(): Record<string, unknown> {
  try {
    return raw();
  } catch (error) {
    throw new Error(`${FILE} does not read (${(error as Error).message}), so desk leaves it alone. Fix it by hand.`);
  }
}
