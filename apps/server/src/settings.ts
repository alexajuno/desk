// What rein needs that a public repo cannot hold, such as the user's sites, logins and the commands that print their
// tokens: ~/.config/rein/settings.json, edited by hand, under dotted names (jira.*, slack.*, github.login, calendar.*,
// voice.command, folders.roots, drawio.*). rein reads it as it starts and again each time it changes, which the kernel
// tells rein (fs.watch), and never writes it. Nothing in it switches a behaviour: "no setting at all", "now that we'll
// serve personal use only" (the user, 27 Dec).
import { readFileSync, watch } from "node:fs";
import { mkdir } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { DATA_DIR, expand, HOME, TEST } from "./config.ts";

// A test copy keeps its own in its copy of the data, which rein fills from the user's for each one (testcopies.ts, copy).
export const FILE = process.env.REIN_SETTINGS ?? (TEST ? join(DATA_DIR, "settings.json") : join(HOME, ".config", "rein", "settings.json"));
const SETTLE = 200; // ms the file's events must stop for before it is read again, as a save comes as a few of them

let whole: Record<string, unknown> = {}; // the file as it last read, every name in it
let broken = ""; // why the file last failed to read, said once
const listeners: ((names: string[]) => void)[] = [];

// Whoever wants the names whose values changed, each time the file is read.
export const onChange = (listener: (names: string[]) => void) => void listeners.push(listener);

// The value a name has in the file, as it last read; undefined while the file leaves it out.
export const value = (name: string): unknown => whole[name];

export function roots(): string[] {
  const set = value("folders.roots");
  return (Array.isArray(set) ? set.map(String) : ["~/projects"]).map((root) => resolve(expand(root)));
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

// Read the file again; one that does not read keeps the values it last gave, said in the log.
export function read() {
  let file: Record<string, unknown>;
  try {
    file = raw();
    broken = "";
  } catch (error) {
    const why = (error as Error).message;
    if (why !== broken) console.error(`rein: ${FILE} does not read, keeping the last values: ${why}`);
    broken = why;
    return;
  }
  const names = [...new Set([...Object.keys(whole), ...Object.keys(file)])].filter((n) => JSON.stringify(whole[n]) !== JSON.stringify(file[n]));
  whole = file;
  if (names.length) for (const listener of listeners) listener(names);
}

// Read the file as rein starts, and watch it from then on.
export async function open() {
  read();
  await mkdir(dirname(FILE), { recursive: true });
  let settling: NodeJS.Timeout | undefined;
  watch(dirname(FILE), (_, name) => {
    if (name !== basename(FILE)) return;
    clearTimeout(settling);
    settling = setTimeout(read, SETTLE);
  }).unref();
}
