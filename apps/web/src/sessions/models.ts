// The composer's chip: the session's model and effort, and a menu to pick others, with the live profile's numbers and
// the context at its foot, as numbers only (the user, 17 Oct: "i kinda hate the warning stuff. just gimme the number").
// The server answers each from what it last heard from Claude Code, at once (models.ts there).
import { reason } from "../api/http";
import { extensions, statuses } from "../store/extensions";
import { closeMenu, openMenu, type MenuItem } from "../ui/menu";
import { toast } from "../ui/toast";

export interface Model {
  value: string;
  name: string;
  efforts: string[];
}

export const EFFORTS: [string, string][] = [["low", "Low"], ["medium", "Medium"], ["high", "High"], ["xhigh", "Extra high"], ["max", "Max"]];
export const effortName = (effort: string) => EFFORTS.find(([value]) => value === effort)?.[1] ?? effort;

let models: Promise<Model[]> | null = null; // Claude Code's list changes only with Claude Code: asked once a page

export function loadModels(): Promise<Model[]> {
  models ??= fetch("/api/models").then(async (res) => {
    if (!res.ok) throw new Error(await reason(res));
    return (await res.json()) as Model[];
  }).catch((error) => {
    models = null;
    throw error;
  });
  return models;
}

export interface Context {
  tokens: number;
  max: number;
  percent: number;
  parts?: { name: string; tokens: number }[];
  buffer?: number;
}

// How full the session's context is, as last counted; null before desk counted it.
async function loadContext(session: string): Promise<Context | null> {
  const res = await fetch(`/api/live/${session}/context`);
  return res.ok ? ((await res.json()) as Context | null) : null;
}

export const tokens = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : `${n}`);

export interface Runs {
  model: string;
  name: string;
  effort: string;
  efforts?: string[]; // what its model takes
}

// claude.ai's line under each model in its picker, found by the family word in the model's name.
const ABOUT: [string, string][] = [["fable", "For your toughest challenges"], ["opus", "For complex work and everyday tasks"],
  ["sonnet", "Most efficient for simpler tasks"], ["haiku", "Fastest for quick answers"]];
const about = (name: string) => ABOUT.find(([family]) => name.toLowerCase().includes(family))?.[1];

type Pick = (set: { model?: string; effort?: string }, shown?: Partial<Runs>) => void;

// The menu under the chip, claude.ai's: the models, then one Effort row that opens the efforts the current model takes
// (so the menu stays one short list, the user, 8 Nov: "not have effort clutters the bar making it that long"), then the
// usage: the extensions' status bar items, a line each, such as seat's live profile and its numbers and pool's room, as
// the window's bar shows them, and how full the session's context is. A phone has no bar, so this is where it reads
// them.
export function runsMenu(anchor: Element, session: string, runs: Runs, pick: Pick) {
  openMenu({
    anchor, className: "runs-menu",
    items: async () => {
      const [list, context] = await Promise.all([loadModels().catch((e) => (toast((e as Error).message), [] as Model[])), loadContext(session).catch(() => null)]);
      const now = list.find((m) => m.value === runs.model || m.name === runs.name);
      // Each model has its own prompt cache, so changing model reads the whole talk again uncached, where changing effort
      // costs nothing (https://code.claude.com/docs/en/prompt-caching.md): the number on the other models' rows.
      const rereads = context?.tokens ? `Re-reads ${tokens(context.tokens)}` : undefined;
      const items: MenuItem[] = list.map((m) => ({ label: m.name, sub: about(m.name), hint: m === now ? undefined : rereads, group: 1, current: m === now, run: () => pick({ model: m.value }, { name: m.name, ...(m.efforts.length ? {} : { effort: "" }) }) }));
      if (!now || now.efforts.length)
        items.push({ label: "Effort", hint: effortName(runs.effort), group: 2, more: true, run: () => effortMenu(anchor, session, runs, pick) });
      for (const i of extensions.bar) {
        const words = statuses(i.text).map((t) => t.replace(/\$\([\w-]+\)/g, "").replace(/\s+/g, " ").trim());
        items.push({ label: [i.name, ...words].filter(Boolean).join(" · "), group: 3, heading: "Usage", info: true });
      }
      if (context) items.push({ label: `Context · ${Math.round(context.percent)}%`, hint: `${tokens(context.tokens)} of ${tokens(context.max)}`, group: 3, heading: "Usage", info: true });
      return items;
    },
  });
}

// The Effort row's menu, in the same place: the efforts the current model takes; Left goes back to the first menu.
async function effortMenu(anchor: Element, session: string, runs: Runs, pick: Pick) {
  const list = await loadModels().catch(() => [] as Model[]);
  const now = list.find((m) => m.value === runs.model || m.name === runs.name);
  const efforts = now ? now.efforts : EFFORTS.map(([value]) => value);
  openMenu({
    anchor, className: "runs-menu",
    onArrow: (step) => { if (step < 0) { closeMenu(); runsMenu(anchor, session, runs, pick); } },
    items: () => EFFORTS.filter(([value]) => efforts.includes(value)).map(([value, label]) => ({
      label, group: 1, heading: "Effort", current: value === runs.effort, run: () => pick({ effort: value }),
    })),
  });
}

// Fetched ahead when the pointer nears the chip, so the menu opens at once.
export const warm = () => void loadModels().catch(() => {});
