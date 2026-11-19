// Theme: a palette, Linear's or one of the user's, Paper or oneui (localStorage.palette, from Settings › Preferences), and light or dark
// as the system is, unless pinned to one in this browser (localStorage.theme). index.html sets both before the page
// draws; this keeps them current when the system or another tab changes them. desk.css reads html[data-palette] and
// html[data-theme].
const systemLight = matchMedia("(prefers-color-scheme: light)");

// The phone's bar takes the panel's colour (index.html's theme-color): each palette's --bg-panel, dark and light, as
// hex, since a meta tag reads no CSS variable.
const BAR: Record<string, [string, string]> = { linear: ["#121213", "#f9f9fa"], paper: ["#1d1815", "#f9f5ed"], oneui: ["#0a0a0d", "#fcfcff"] }; // colour-ok

export function applyTheme() {
  const root = document.documentElement;
  const palette: string = localStorage.palette in BAR ? localStorage.palette : "linear";
  root.dataset.palette = palette;
  root.dataset.theme = ["light", "dark"].includes(localStorage.theme) ? localStorage.theme
    : systemLight.matches ? "light" : "dark";
  const [dark, light] = BAR[palette];
  document.querySelector('meta[name=theme-color][media*="dark"]')?.setAttribute("content", dark);
  document.querySelector('meta[name=theme-color][media*="light"]')?.setAttribute("content", light);
}

export function watchTheme() {
  applyTheme();
  systemLight.addEventListener("change", applyTheme);
  addEventListener("storage", applyTheme);
}
