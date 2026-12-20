// Pure helpers and cached discovery for Google Antigravity CLI (`agy`).
// Every agy model value in desk carries the "agy:" prefix so it never collides with Claude Code's model IDs or aliases.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export const AGY_PREFIX = "agy:";
export const AGY_EFFORTS = ["low", "medium", "high", "xhigh"] as const;
export type AgyEffort = (typeof AGY_EFFORTS)[number];

export interface AgyModel {
  value: string; // e.g. "agy:gemini-helium"
  name: string; // e.g. "Gemini Helium"
  efforts: string[]; // e.g. ["low", "medium", "high", "xhigh"]
  effort: string; // default effort, e.g. "high"
  variants: Record<string, string>; // effort -> exact agy CLI model id (e.g. high -> "gemini-helium-high")
  cliId: string; // fallback CLI model id when there are no effort variants
}

export interface AgyQuota {
  group: string; // e.g. "Gemini Models"
  label: string; // e.g. "Weekly Limit"
  remaining: number; // 0-100
  used: number; // 0-100
  resets: string; // e.g. "2026-12-27 19:35 +07"
}

export const isAgyModel = (model?: string | null): boolean => Boolean(model && model.startsWith(AGY_PREFIX));

// Same directory encoding convention as Claude Code transcripts.
export const encodeProjectDir = (cwd: string): string => cwd.replace(/[^a-zA-Z0-9-]/g, "-");

// Strip ANSI escape sequences and spinner carriage-return updates, keeping the final line content.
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

// Parse `agy models` stdout into grouped families with effort variants that fit desk's Model + Effort picker.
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

// Resolve a desk model value + effort to the exact `agy --model <id>` argument.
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
  // Exact variant already provided (e.g. "agy:gemini-helium-high").
  if (EFFORT_SUFFIX.test(raw)) return raw;
  // Fallback when known models haven't loaded yet.
  return effort ? `${raw}-${effort}` : raw;
}

// Given an exact agy CLI model id (e.g. "gemini-helium-high"), split back into desk's (value, effort).
export function splitCliModel(cliId: string): { model: string; effort: string } {
  const raw = cliId.startsWith(AGY_PREFIX) ? cliId.slice(AGY_PREFIX.length) : cliId;
  const suffix = EFFORT_SUFFIX.exec(raw);
  if (!suffix) return { model: `${AGY_PREFIX}${raw}`, effort: "" };
  const effort = suffix[1].toLowerCase();
  return { model: `${AGY_PREFIX}${raw.slice(0, -suffix[0].length)}`, effort };
}

// Parse `agy usage` stdout:
//   Quota:
//   Gemini Models  Weekly Limit Remaining  94%  2026-12-27 19:35 +07
export function parseAgyUsage(stdout: string): AgyQuota[] {
  const cleaned = cleanCliOutput(stdout);
  const quotas: AgyQuota[] = [];
  for (const line of cleaned.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || /^quota:?$/i.test(trimmed)) continue;
    const parts = trimmed.split(/\t+|\s{2,}/).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 3) continue;
    const pctIndex = parts.findIndex((p) => /^\d{1,3}%$/.test(p));
    if (pctIndex < 2) continue;
    const pct = Math.max(0, Math.min(100, Number(parts[pctIndex].slice(0, -1))));
    const rawLabel = parts[pctIndex - 1];
    const isRemaining = /remaining/i.test(rawLabel);
    const label = rawLabel.replace(/\s*remaining\s*$/i, "").trim() || rawLabel;
    const remaining = isRemaining ? pct : 100 - pct;
    const used = 100 - remaining;
    quotas.push({
      group: parts.slice(0, pctIndex - 1).join(" "),
      label,
      remaining,
      used,
      resets: parts.slice(pctIndex + 1).join(" "),
    });
  }
  return quotas;
}

// Map an agy tool call to desk's Claude-compatible tool name and input shape so the chat panel renders steps cleanly.
export function mapToolCall(toolName: string, params: Record<string, unknown> = {}): { name: string; input: Record<string, unknown> } {
  const pick = (...keys: string[]) => keys.map((k) => params[k]).find((v) => v !== undefined);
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
      return {
        name: "Read",
        input: { file_path: String(pick("Path", "AbsolutePath", "file_path") ?? "") },
      };
    case "write_to_file":
      return {
        name: "Write",
        input: { file_path: String(pick("Path", "TargetFile", "file_path") ?? "") },
      };
    case "replace_file_content":
    case "multi_replace_file_content":
    case "sed_file":
      return {
        name: "Edit",
        input: { file_path: String(pick("Path", "TargetFile", "file_path") ?? "") },
      };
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
    default:
      return { name: toolName, input: params };
  }
}

// --- cached `agy models` lookup ------------------------------------------------------------------------------------

const MODEL_CACHE_MS = 10 * 60_000;
let cachedModels: AgyModel[] = [];
let cachedAt = 0;
let inflight: Promise<AgyModel[]> | null = null;

function findAgyBinary(): string | null {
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

// Return last known agy models immediately, refreshing in the background when stale.
export function knownModels(): AgyModel[] {
  if (!cachedModels.length || Date.now() - cachedAt > MODEL_CACHE_MS) void fetchModels();
  return cachedModels;
}
