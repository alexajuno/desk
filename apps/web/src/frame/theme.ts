// Theme: a palette, Linear's or one of the user's (localStorage.palette), and light or dark
// as the system is, unless pinned to one in this browser (localStorage.theme). index.html sets both before the page
// draws; this keeps them current when the system or another tab changes them. desk.css reads html[data-palette] and
// html[data-theme].
import { observable, runInAction } from "mobx";

const systemLight = matchMedia("(prefers-color-scheme: light)");

export type IconSet = "desk" | "noel";
export type DecorSet = "none" | "noel";
const EXTRAS: Record<string, { icons: IconSet; decor: DecorSet }> = { noel: { icons: "noel", decor: "noel" } };
export const extras = observable({ icons: "desk" as IconSet, decor: "none" as DecorSet, dark: true });

// The phone's bar takes the panel's colour (index.html's theme-color): each palette's --bg-panel, dark and light, as
// hex, since a meta tag reads no CSS variable.
const BAR: Record<string, [string, string]> = { linear: ["#121213", "#f9f9fa"], paper: ["#1d1815", "#f9f5ed"], oneui: ["#0a0a0d", "#fcfcff"], jetbrains: ["#191a1c", "#ffffff"], noel: ["#09130f", "#fffdfa"] }; // colour-ok

export function previewTheme(picked: string | undefined, mode: string | undefined) {
  const root = document.documentElement;
  const palette = picked && picked in BAR ? picked : "linear";
  root.dataset.palette = palette;
  const brought = EXTRAS[palette] ?? { icons: "desk", decor: "none" };
  root.dataset.icons = brought.icons;
  root.dataset.decor = brought.decor;
  root.dataset.theme = mode === "light" || mode === "dark" ? mode : systemLight.matches ? "light" : "dark";
  runInAction(() => Object.assign(extras, brought, { dark: root.dataset.theme === "dark" }));
  const [dark, light] = BAR[palette];
  document.querySelector('meta[name=theme-color][media*="dark"]')?.setAttribute("content", dark);
  document.querySelector('meta[name=theme-color][media*="light"]')?.setAttribute("content", light);
}

export const applyTheme = () => previewTheme(localStorage.palette, localStorage.theme);

export function watchTheme() {
  applyTheme();
  systemLight.addEventListener("change", applyTheme);
  addEventListener("storage", applyTheme);
}
