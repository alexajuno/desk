import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export const AGY_PREFIX = "agy:";
export const AGY_EFFORTS = ["low", "medium", "high", "xhigh"] as const;
export type AgyEffort = (typeof AGY_EFFORTS)[number];

export interface AgyModel {
  value: string;
  name: string;
  efforts: string[];
  effort: string;
  variants: Record<string, string>;
  cliId: string;
}

export const isAgyModel = (model?: string | null): boolean => Boolean(model && model.startsWith(AGY_PREFIX));

export const encodeProjectDir = (cwd: string): string => cwd.replace(/[^a-zA-Z0-9-]/g, "-");

export function cleanCliOutput(raw: string): string {
  return raw
    .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "")
    .split("\n")
    .map((line) => {
      const parts = line.split("\r");
      return parts[parts.length - 1] ?? "";
    })
    .join("\n")
    .trim();
}

const EFFORT_SUFFIX = /-(low|medium|high|xhigh|max)$/;
const LABEL_SUFFIX = /\s*\((Low|Medium|High|XHigh|Extra(?: High)?|Max)\)\s*$/i;
const EFFORT_ORDER = new Map<string, number>([["low", 0], ["medium", 1], ["high", 2], ["xhigh", 3], ["max", 4]]);

export function parseAgyModels(stdout: string): AgyModel[] {
  const cleaned = cleanCliOutput(stdout);
  const families = new Map<string, AgyModel>();
  for (const line of cleaned.split("\n")) {
    const match = /^\s*([a-z0-9._:-]+)(?:\t+|\s{2,})(.+?)\s*$/i.exec(line);
    if (!match) continue;
    const [, cliId, rawLabel] = match;
    const suffix = EFFORT_SUFFIX.exec(cliId);
    const effort = suffix?.[1]?.toLowerCase() ?? "";
    const baseId = effort ? cliId.slice(0, -suffix![0].length) : cliId;
    const value = `${AGY_PREFIX}${baseId}`;
    const name = rawLabel.replace(LABEL_SUFFIX, "").trim() || baseId;
    let entry = families.get(value);
    if (!entry) {
      entry = { value, name, efforts: [], effort: "", variants: {}, cliId };
      families.set(value, entry);
    }
    if (effort) {
      if (!entry.efforts.includes(effort)) entry.efforts.push(effort);
      entry.variants[effort] = cliId;
    }
  }
  const result = [...families.values()];
  for (const m of result) {
    m.efforts.sort((a, b) => (EFFORT_ORDER.get(a) ?? 99) - (EFFORT_ORDER.get(b) ?? 99));
    m.effort = m.efforts.includes("high") ? "high" : (m.efforts[0] ?? "");
    if (m.effort && m.variants[m.effort]) m.cliId = m.variants[m.effort];
  }
  return result;
}

export function resolveCliModel(model: string | undefined, effort: string | undefined, known: AgyModel[] = []): string | undefined {
  if (!model) return undefined;
  const raw = model.startsWith(AGY_PREFIX) ? model.slice(AGY_PREFIX.length) : model;
  if (!raw) return undefined;
  const family = known.find((m) => m.value === model || m.value === `${AGY_PREFIX}${raw}`);
  if (family) {
    if (effort && family.variants[effort]) return family.variants[effort];
    if (family.effort && family.variants[family.effort]) return family.variants[family.effort];
    return family.cliId;
  }
  if (EFFORT_SUFFIX.test(raw)) return raw;
  return effort ? `${raw}-${effort}` : raw;
}

export function splitCliModel(cliId: string): { model: string; effort: string } {
  const raw = cliId.startsWith(AGY_PREFIX) ? cliId.slice(AGY_PREFIX.length) : cliId;
  const suffix = EFFORT_SUFFIX.exec(raw);
  if (!suffix) return { model: `${AGY_PREFIX}${raw}`, effort: "" };
  const effort = suffix[1].toLowerCase();
  return { model: `${AGY_PREFIX}${raw.slice(0, -suffix[0].length)}`, effort };
}

const picker = (params: Record<string, unknown>) => (...keys: string[]) => keys.map((k) => params[k]).find((v) => v !== undefined);

interface Replacement {
  from: string;
  to: string;
  line: number;
}

function replacementsOf(params: Record<string, unknown>): Replacement[] {
  const several = picker(params)("ReplacementChunks", "Edits");
  const all = Array.isArray(several) ? (several as Record<string, unknown>[]) : [params];
  return all.map((one) => {
    const pick = picker(one);
    return { from: String(pick("TargetContent", "Target") ?? ""), to: String(pick("ReplacementContent", "Replacement") ?? ""), line: Number(pick("StartLine") ?? 1) };
  }).filter((r) => r.from !== r.to);
}

export function mapToolCall(toolName: string, params: Record<string, unknown> = {}): { name: string; input: Record<string, unknown> } {
  const pick = picker(params);
  const file_path = String(pick("TargetFile", "AbsolutePath", "Path", "file_path") ?? "");
  switch (toolName) {
    case "run_command":
      return {
        name: "Bash",
        input: {
          command: String(pick("CommandLine", "command") ?? ""),
          ...(pick("toolSummary") ? { description: String(pick("toolSummary")) } : {}),
        },
      };
    case "view_file":
    case "read_file":
      return { name: "Read", input: { file_path } };
    case "write_to_file":
    case "write_file":
      return { name: "Write", input: { file_path, content: String(pick("CodeContent", "Content") ?? "") } };
    case "replace_file_content":
    case "multi_replace_file_content":
    case "edit_file": {
      const edits = replacementsOf(params).map((r) => ({ old_string: r.from, new_string: r.to }));
      return { name: "Edit", input: { file_path, ...(edits.length === 1 ? edits[0] : { edits }) } };
    }
    case "sed_file":
      return { name: "Edit", input: { ...params, file_path } };
    case "grep_search":
      return {
        name: "Grep",
        input: {
          pattern: String(pick("Query", "Pattern", "pattern") ?? ""),
          ...(pick("SearchPath", "path") ? { path: String(pick("SearchPath", "path")) } : {}),
        },
      };
    case "find_by_name":
      return {
        name: "Glob",
        input: {
          pattern: String(pick("Pattern", "pattern") ?? ""),
          ...(pick("SearchDirectory", "path") ? { path: String(pick("SearchDirectory", "path")) } : {}),
        },
      };
    case "list_dir":
      return {
        name: "LS",
        input: { path: String(pick("DirectoryPath", "path") ?? "") },
      };
    case "search_web":
      return { name: "WebSearch", input: { query: String(pick("query", "Query") ?? "") } };
    case "read_url_content":
      return { name: "WebFetch", input: { url: String(pick("Url", "url") ?? "") } };
    default:
      return { name: toolName, input: params };
  }
}

interface FileChange {
  filePath: string;
  type?: "create";
  content?: string;
  structuredPatch?: { oldStart: number; newStart: number; lines: string[] }[];
}

const linesOf = (text: string) => (text ? text.replace(/\n$/, "").split("\n") : []);

export function fileChange(toolName: string, params: Record<string, unknown>, now: string | null): FileChange | null {
  const { name, input } = mapToolCall(toolName, params);
  const filePath = String(input.file_path ?? "");
  if (!filePath) return null;
  if (name === "Write") return { filePath, type: "create", content: String(input.content ?? "") };
  if (name !== "Edit" || toolName === "sed_file") return null;
  let shift = 0;
  const placed = replacementsOf(params).map((r) => {
    const at = r.to ? (now ?? "").indexOf(r.to) : -1;
    return { ...r, newStart: at >= 0 ? (now ?? "").slice(0, at).split("\n").length : null };
  }).sort((a, b) => (a.newStart ?? a.line) - (b.newStart ?? b.line));
  const structuredPatch = placed.map((r) => {
    const from = linesOf(r.from), to = linesOf(r.to), newStart = r.newStart ?? r.line + shift;
    let head = 0, tail = 0;
    while (head < Math.min(from.length, to.length) && from[head] === to[head]) head++;
    while (tail < Math.min(from.length, to.length) - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++;
    const hunk = {
      oldStart: newStart - shift,
      newStart,
      lines: [
        ...from.slice(0, head).map((l) => ` ${l}`),
        ...from.slice(head, from.length - tail).map((l) => `-${l}`),
        ...to.slice(head, to.length - tail).map((l) => `+${l}`),
        ...from.slice(from.length - tail).map((l) => ` ${l}`),
      ],
    };
    shift += to.length - from.length;
    return hunk;
  });
  return structuredPatch.length ? { filePath, structuredPatch } : null;
}

export function quotaReset(error: string, now = Date.now()): number | null {
  const m = /resets in (?=\d)(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/i.exec(error);
  if (!m) return null;
  return now + ((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * 1000;
}

const MODEL_CACHE_MS = 10 * 60_000;
let cachedModels: AgyModel[] = [];
let cachedAt = 0;
let inflight: Promise<AgyModel[]> | null = null;

export function findAgyBinary(): string | null {
  const pathDirs = (process.env.PATH ?? "").split(":").filter(Boolean);
  for (const dir of [...pathDirs, join(process.env.HOME ?? "", ".local", "bin")]) {
    const candidate = join(dir, "agy");
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function fetchModels(force = false): Promise<AgyModel[]> {
  if (!force && cachedModels.length && Date.now() - cachedAt < MODEL_CACHE_MS) return Promise.resolve(cachedModels);
  if (inflight) return inflight;
  const bin = findAgyBinary();
  if (!bin) return Promise.resolve(cachedModels);
  inflight = new Promise<AgyModel[]>((resolve) => {
    execFile(bin, ["models"], { timeout: 20_000 }, (error, stdout) => {
      if (!error && stdout) {
        const parsed = parseAgyModels(stdout);
        if (parsed.length) {
          cachedModels = parsed;
          cachedAt = Date.now();
        }
      }
      resolve(cachedModels);
    });
  }).finally(() => {
    inflight = null;
  });
  return inflight;
}

export function knownModels(): AgyModel[] {
  if (!cachedModels.length || Date.now() - cachedAt > MODEL_CACHE_MS) void fetchModels();
  return cachedModels;
}
