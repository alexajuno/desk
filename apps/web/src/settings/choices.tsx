import { observable, runInAction } from "mobx";
import type { ReactNode } from "react";
import { reason } from "../api/http";
import { applyTheme, previewTheme } from "../frame/theme";
import { EFFORTS, loadModels } from "../sessions/models";
import { reloadPages } from "../store/ui";
import { GLYPH } from "../ui/icons";
import { openMenu, type MenuItem } from "../ui/menu";
import { toast } from "../ui/toast";

export const THEMES: [string, string][] = [["system", "System preference"], ["light", "Light"], ["dark", "Dark"]];
export const PALETTES: [string, string][] = [["linear", "Linear"], ["paper", "Paper"], ["oneui", "oneui"]];
export const SLOTS = [1, 2, 3, 4];

export const look = observable({
  theme: ["light", "dark"].includes(localStorage.theme) ? (localStorage.theme as string) : "system",
  palette: (document.documentElement.dataset.palette ?? "linear") as string,
});

export function setTheme(to: string) {
  if (to === "system") delete localStorage.theme;
  else localStorage.theme = to;
  applyTheme();
  runInAction(() => { look.theme = to; });
}

export function setPalette(to: string) {
  if (to === "linear") delete localStorage.palette;
  else localStorage.palette = to;
  applyTheme();
  runInAction(() => { look.palette = to; });
}

export const patchSettings = (changes: object) =>
  fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(changes) });

async function save(changes: object) {
  const res = await patchSettings(changes);
  if (!res.ok) return void toast(await reason(res));
  await reloadPages();
}

interface Choice extends MenuItem { preview?: () => void }

async function choicesOf(id: string): Promise<Choice[]> {
  if (id === "theme") return THEMES.map(([value, label]) => ({
    label, icon: GLYPH[value as keyof typeof GLYPH], current: value === look.theme,
    preview: () => previewTheme(localStorage.palette, value), run: () => setTheme(value),
  }));
  if (id === "palette") return PALETTES.map(([value, label]) => ({
    label, current: value === look.palette,
    preview: () => previewTheme(value, localStorage.theme), run: () => setPalette(value),
  }));
  const res = await fetch("/api/settings");
  if (!res.ok) throw new Error(await reason(res));
  const now = (await res.json()) as Record<string, string | number | boolean>;
  const choice = (value: string | number | boolean, label: string): Choice =>
    ({ label, current: value === now[id], run: () => void save({ [id]: value }) });
  if (typeof now[id] === "boolean") return [choice(true, "On"), choice(false, "Off")];
  if (id === "test_slots") return SLOTS.map((n) => choice(n, String(n)));
  const models = await loadModels();
  if (id === "chat_model") return models.map((m) => choice(m.value, m.name));
  const model = models.find((m) => m.value === now.chat_model);
  return EFFORTS.filter(([value]) => !model || model.efforts.includes(value)).map(([value, label]) => choice(value, label));
}

export function pickSetting(id: string, title: string) {
  let all: Promise<Choice[]> | null = null;
  openMenu({
    center: true, filter: "input", icon: GLYPH.sliders, placeholder: title, foot: "Select", empty: "No results",
    items: async (query) => {
      all ??= choicesOf(id).catch((error: Error) => { toast(error.message); return []; });
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      return (await all).filter((c) => words.every((w) => c.label.toLowerCase().includes(w)));
    },
    onActive: (item) => (item as Choice).preview?.(),
    onClose: applyTheme,
  });
}
