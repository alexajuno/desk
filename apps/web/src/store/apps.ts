import { createStore, type SwitchApp } from "luic";
import { go } from "../app/nav";

const LIST = "apps", LEFT = "apps left";

function kept<T>(store: Storage, key: string): T[] {
  try {
    const found = JSON.parse(store.getItem(key) ?? "[]");
    return Array.isArray(found) ? found : [];
  } catch {
    return [];
  }
}

const DESK: SwitchApp = { name: "desk", href: "/", mark: "/favicon.svg" };
const known = kept<SwitchApp>(localStorage, LIST);
const list = createStore<SwitchApp[]>(known.length ? known : [DESK]);
let trail = kept<{ href: string; path: string }>(sessionStorage, LEFT).filter((l) => typeof l.path === "string");

export const appOf = (id: string) => list.get().find((app) => app.href === `/${id}/`);
export const appHolding = (path: string) => list.get().find((app) => app.href !== "/" && (path === app.href.slice(0, -1) || path.startsWith(app.href))) ?? list.get().find((app) => app.href === "/") ?? DESK;

export function noteLeft(path: string) {
  const { href } = appHolding(path.split("?")[0]);
  trail = [{ href, path }, ...trail.filter((l) => l.href !== href)];
  sessionStorage.setItem(LEFT, JSON.stringify(trail));
}

const open = (app: SwitchApp) => go(trail.find((l) => l.href === app.href)?.path ?? app.href);

export const apps = {
  list,
  go: open,
  take(next: SwitchApp[]) {
    const said = JSON.stringify(next);
    if (said === JSON.stringify(list.get())) return;
    localStorage.setItem(LIST, said);
    list.set(next);
  },
  last() {
    const here = appHolding(location.pathname), others = list.get().filter((app) => app.href !== here.href);
    const app = trail.flatMap((l) => others.find((o) => o.href === l.href) ?? [])[0] ?? others[0];
    if (app) open(app);
  },
};
