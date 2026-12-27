import { observable, runInAction } from "mobx";
import type { ReactNode } from "react";
import { reason } from "../api/http";
import { reloadPages } from "../store/ui";
import { GLYPH } from "../ui/icons";
import { openMenu, type MenuItem } from "../ui/menu";
import { toast } from "luic";
import { applyTheme, pinTheme, type Mode } from "luic/theme";

export const THEMES: [string, string][] = [["system", "System preference"], ["light", "Light"], ["dark", "Dark"]];

export const look = observable({
  theme: ["light", "dark"].includes(localStorage.theme) ? (localStorage.theme as string) : "system",
});

export function setTheme(to: string) {
  pinTheme(to === "system" ? null : to as Mode);
  runInAction(() => { look.theme = to; });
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
    preview: () => { document.documentElement.dataset.theme = value === "system" ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : value; }, run: () => setTheme(value),
  }));
  const res = await fetch("/api/settings");
  if (!res.ok) throw new Error(await reason(res));
  const now = (await res.json()) as Record<string, string | number | boolean>;
  const choice = (value: string | number | boolean, label: string): Choice =>
    ({ label, current: value === now[id], run: () => void save({ [id]: value }) });
  if (typeof now[id] === "boolean") return [choice(true, "On"), choice(false, "Off")];
  return [];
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
