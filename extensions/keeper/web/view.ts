import { useSyncExternalStore } from "react";
import { createStore, toast } from "luic";
import { draft, draw, load, place } from "./page";

export type Making = "event" | "spend" | "wish";
export const making = createStore<Making | null>(null);

export function make(kind?: Making) {
  const { view } = place.get(), to = kind ?? (view === "time" || view === "analytics" ? "event" : view === "wishes" ? "wish" : "spend");
  if (to === "event" && !draft.get()) draw();
  making.set(to);
}

export function made() {
  making.set(null);
  draft.set(null);
}

export const useMedia = (query: string) => useSyncExternalStore((told) => {
  const media = matchMedia(query);
  media.addEventListener("change", told);
  return () => media.removeEventListener("change", told);
}, () => matchMedia(query).matches);

export async function saved(text: string, undo: () => Promise<unknown>) {
  await load();
  toast(text, { label: "Undo", kbd: "Ctrl Z", run: () => undo().then(load, (error: Error) => toast(error.message)) });
}
