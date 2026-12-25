import { apps } from "../store/apps";
import { type AppDef, define, drop } from "./define";

const found = import.meta.glob<{ app: AppDef }>("../../../../extensions/*/web/app.tsx");
const loading = new Map<string, Promise<void>>();

const loader = (id: string) => found[`../../../../extensions/${id}/web/app.tsx`];

export function load(id: string): Promise<void> {
  const from = loader(id);
  if (!from) return Promise.resolve();
  let held = loading.get(id);
  if (!held) {
    held = from().then(({ app }) => define(app), (error) => { loading.delete(id); throw error; });
    loading.set(id, held);
  }
  return held;
}

const idOf = (href: string) => href.slice(1, -1);
const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 300));

export function watchModules() {
  const take = () => {
    const ids = apps.list.get().map((app) => idOf(app.href)).filter(Boolean);
    for (const id of loading.keys()) if (!ids.includes(id)) { loading.delete(id); drop(id); }
    idle(() => { for (const id of ids) void load(id).catch((error) => console.error(`the module ${id}`, error)); });
  };
  take();
  apps.list.subscribe(take);
}
