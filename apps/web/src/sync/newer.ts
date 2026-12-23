import type { DataRouter } from "react-router";
import { toast } from "../ui/toast";

const QUIET = 3000;
const NEAR = 80;
const FIELD = "textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file]), [contenteditable=true]";

const running = [...document.querySelectorAll("script[src^='/assets/'], link[href^='/assets/']")]
  .map((el) => el.getAttribute("src") ?? el.getAttribute("href")).sort().join(" ");

let newer = "", touchedAt = 0, looking = false;
const typed = new Set<HTMLElement>(), scrolled = new Set<Element>(), holds = new Set<symbol>();

export function hold(): () => void {
  const key = Symbol();
  holds.add(key);
  return () => { holds.delete(key); };
}

const textOf = (el: HTMLElement) => ("value" in el ? String(el.value) : el.textContent ?? "").trim();
const midway = (el: Element) => el.clientWidth > innerWidth / 2 && el.scrollTop > NEAR && el.scrollHeight - el.clientHeight - el.scrollTop > NEAR;

function free(): boolean {
  for (const set of [typed, scrolled]) for (const el of set) if (!el.isConnected) (set as Set<Element>).delete(el);
  return !holds.size && ![...typed].some(textOf) && ![...scrolled].some(midway) && !document.querySelector("[role=dialog], [role=menu]")
    && (document.hidden || performance.now() - touchedAt > QUIET);
}

function reload(to?: string) {
  sessionStorage.reloadedFor = newer;
  if (to) location.assign(to);
  else location.reload();
}

const say = () => toast("desk updated");

function current(app: string, version: string) {
  const before = sessionStorage.version, updated = sessionStorage.reloadedFor === app || (before && version && before !== version);
  sessionStorage.removeItem("reloadedFor");
  if (version) sessionStorage.version = version;
  if (!updated) return;
  if (document.hasFocus()) say();
  else addEventListener("focus", say, { once: true });
}

export function served(app: string, version = "") {
  newer = "";
  if (app === running) return current(app, version);
  if (!app || !running || sessionStorage.reloadedFor === app) return;
  newer = app;
  if (!looking) setInterval(() => { if (newer && free()) reload(); }, 1000);
  looking = true;
}

export function watchApp(router: DataRouter) {
  const touched = () => { touchedAt = performance.now(); };
  for (const kind of ["keydown", "pointerdown", "wheel", "touchmove"]) document.addEventListener(kind, touched, { capture: true, passive: true });
  document.addEventListener("scroll", (e) => { if (e.target instanceof Element) scrolled.add(e.target); }, { capture: true, passive: true });
  document.addEventListener("input", (e) => {
    const field = (e.target as Element).closest<HTMLElement>(FIELD);
    if (field && !field.matches(".composer-input")) typed.add(field);
  }, true);
  router.subscribe(({ navigation }) => { if (newer && navigation.location && !holds.size) reload(router.createHref(navigation.location)); });
}
