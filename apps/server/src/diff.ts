import { git } from "./agents.ts";
import { run } from "./proc.ts";

// One line of a hunk: what it is (" " kept, "+" added, "-" deleted), its numbers in the old and the new file, its text.
export type Line = [kind: " " | "+" | "-", old: number | null, now: number | null, text: string];
export type Hunk = { header: string; lines: Line[] };
export type FileDiff = { path: string; was?: string; old?: string; blob?: string; gone?: true; added: number; deleted: number; binary?: true; cut?: true; length?: number; hunks: Hunk[]; since?: FileDiff; threads?: Placed[] };
export type Placed = { id: string; start_line: number; line: number } | { id: string; outdated: true };

// A file's hunks stop past this many lines, marked cut, so one generated file can't swamp the page.
const MOST_LINES = 3000;

// Two commits never change, so neither does the diff between them: each is read from git once.
const read = new Map<string, Promise<FileDiff[]>>();

const DIFF = ["--no-color", "--no-ext-diff", "--find-renames", "--full-index", "-U3"];

export function between(cwd: string, from: string, to: string): Promise<FileDiff[]> {
  const key = [cwd, from, to].join("\0");
  if (!read.has(key)) {
    if (read.size > 500) read.delete(read.keys().next().value!);
    const got = git(cwd, "-c", "core.quotepath=false", "diff", ...DIFF, from, to).then((text) => measured(cwd, to, parse(text ?? "")));
    got.then((files) => { if (!files.length) read.delete(key); }); // git may have failed: try again next time
    read.set(key, got);
  }
  return read.get(key)!;
}

// How long each file is, all in one git run: git grep counts the lines that match "", which is
// every line, a last one with no line break too, and leaves out a binary file (-I), an empty one and one not there.
async function measured(cwd: string, commit: string, files: FileDiff[]): Promise<FileDiff[]> {
  const text = files.some((f) => !f.binary)
    ? await git(cwd, "grep", "-I", "-c", "", commit, "--", ...files.filter((f) => !f.binary).map((f) => `:(literal)${f.path}`))
    : null;
  const lengths = new Map<string, number>();
  for (const line of (text ?? "").split("\n")) { // <commit>:<path>:<count>, the path perhaps holding a colon of its own
    const end = line.lastIndexOf(":");
    if (line.startsWith(`${commit}:`) && end > commit.length) lengths.set(line.slice(commit.length + 1, end), Number(line.slice(end + 1)));
  }
  for (const f of files) if (lengths.has(f.path)) f.length = lengths.get(f.path);
  return files;
}

export async function sinceOf(cwd: string, blob: string, f: FileDiff): Promise<FileDiff | null> {
  const text = f.blob && (await git(cwd, "diff", ...DIFF, blob, f.blob));
  const got = text ? parse(text)[0] : undefined;
  return got ? { ...got, path: f.path, was: undefined, length: f.length } : null;
}

export async function editsOf(cwd: string, old: string, blob: string): Promise<string | null> {
  const text = await git(cwd, "diff", "--no-color", "--no-ext-diff", "-U0", old, blob);
  return text === null ? null : text.split("\n").slice(4).filter((l) => l[0] === "+" || l[0] === "-").join("\n");
}

const held = new Map<string, Promise<string[] | null>>();

export function linesOf(cwd: string, blob: string): Promise<string[] | null> {
  const key = `${cwd}\0${blob}`;
  const got = held.get(key) ?? run(["git", "cat-file", "blob", blob], { cwd })
    .then((r) => (r.code === 0 ? lines(r.stdout) : null), () => null);
  held.delete(key); // so it counts as read last
  held.set(key, got);
  if (held.size > 50) held.delete(held.keys().next().value!);
  got.then((read) => { if (!read) held.delete(key); }); // git may have failed: try again next time
  return got;
}

const lines = (text: string) => {
  const all = text.split("\n");
  if (text.endsWith("\n")) all.pop();
  return all;
};

// git's unified diff, file by file.
export function parse(text: string): FileDiff[] {
  const files: FileDiff[] = [];
  let file: FileDiff | null = null, hunk: Hunk | null = null, old = 0, now = 0, count = 0;
  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git ")) {
      const m = / b\/(.*)$/.exec(line);
      file = { path: m ? m[1] : line.slice(11), added: 0, deleted: 0, hunks: [] };
      files.push(file);
      hunk = null; count = 0;
    } else if (!file) continue;
    else if (!hunk && line.startsWith("rename from ")) file.was = line.slice(12);
    else if (!hunk && line.startsWith("rename to ")) file.path = line.slice(10);
    else if (!hunk && line.startsWith("+++ ") && line !== "+++ /dev/null") file.path = line.slice(6);
    else if (!hunk && line.startsWith("Binary files ")) file.binary = true;
    else if (!hunk && line.startsWith("deleted file mode ")) file.gone = true;
    else if (!hunk && line.startsWith("index ")) {
      const [, old, blob] = /^index ([0-9a-f]+)\.\.([0-9a-f]+)/.exec(line) ?? [];
      if (old && !/^0+$/.test(old)) file.old = old;
      if (blob && !/^0+$/.test(blob)) file.blob = blob;
    }
    else if (line.startsWith("@@ ")) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(line);
      if (!m) continue;
      [old, now] = [Number(m[1]), Number(m[2])];
      hunk = { header: m[3], lines: [] };
      if (count < MOST_LINES) file.hunks.push(hunk);
    } else if (hunk && (line[0] === " " || line[0] === "+" || line[0] === "-")) {
      const kind = line[0] as Line[0];
      if (kind === "+") file.added++;
      if (kind === "-") file.deleted++;
      if (count++ >= MOST_LINES) { file.cut = true; continue; }
      hunk.lines.push([kind, kind === "+" ? null : old++, kind === "-" ? null : now++, line.slice(1)]);
    }
  }
  return files;
}
