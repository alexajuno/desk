import { observable, runInAction } from "mobx";
import type { ComponentType, ReactElement, ReactNode } from "react";

export interface Action { id: string; icon: ReactNode; label: string; also?: string; hint?: string; says?: string; group?: string; short?: string; run: () => unknown }
export type KeyGroup = [string, [string, string][]];

export interface PageDef {
  id: string;
  name: string;
  keys: string;
  icon: ReactElement<{ className?: string }>;
  to?: string;
  under?: string[];
  rail?: boolean;
  count?: () => number;
  waits?: () => boolean;
  label?: string;
  also?: string;
  run?: () => unknown;
}

export interface AppDef {
  id: string;
  name: string;
  home: string;
  pages: PageDef[];
  create: () => Action[];
  creates: [string, string];
  page?: ComponentType;
  over?: ComponentType;
  chat?: AppChat;
  inbox?: { id: string; pane: ComponentType<{ moved?: string }> };
  suggest?: (text: string) => Action[];
  everywhere?: () => Action[];
  commands: () => Action[];
  navigation: [string, string][];
  keys: KeyGroup[];
  onKey: (e: KeyboardEvent) => void;
  start?: () => () => void;
}

export interface AppChat {
  agent: string;
  session: () => Promise<string | null>;
  keep: (session: string) => Promise<unknown>;
}

const defined = observable.array<AppDef>([], { deep: false });

const stops = new Map<string, () => void>();

export function define(app: AppDef) {
  drop(app.id);
  runInAction(() => defined.push(app));
  const stop = app.start?.();
  if (stop) stops.set(app.id, stop);
}

export function drop(id: string) {
  stops.get(id)?.();
  stops.delete(id);
  runInAction(() => void defined.replace(defined.filter((a) => a.id !== id)));
}

const inside = (path: string, at: string) => path === at || path.startsWith(`${at}/`);

export const appAt = (path = location.pathname): AppDef => defined.find((app) => app.home !== "/" && inside(path, app.home)) ?? defined[0];

export const railed = (app: AppDef) => app.pages.filter((p) => p.rail !== false && p.to);

export const isHere = (page: PageDef, path: string) => [page.to!, ...(page.under ?? [])].some((at) => inside(path, at));

export const everywhere = () => defined.flatMap((app) => app.everywhere?.() ?? []);
export const suggested = (text: string) => defined.flatMap((app) => app.suggest?.(text) ?? []);
export const askedBy = (id: string | null) => defined.find((app) => app.inbox && app.inbox.id === id);
