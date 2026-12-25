import { observable, runInAction } from "mobx";
import type { ReactElement, ReactNode } from "react";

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
  commands: () => Action[];
  navigation: [string, string][];
  keys: KeyGroup[];
  onKey: (e: KeyboardEvent) => void;
}

const defined = observable.array<AppDef>([], { deep: false });

export const define = (app: AppDef) => runInAction(() => {
  const at = defined.findIndex((a) => a.id === app.id);
  if (at < 0) defined.push(app);
  else defined[at] = app;
});

const inside = (path: string, at: string) => path === at || path.startsWith(`${at}/`);

export const appAt = (path = location.pathname): AppDef => defined.find((app) => app.home !== "/" && inside(path, app.home)) ?? defined[0];

export const railed = (app: AppDef) => app.pages.filter((p) => p.rail !== false && p.to);

export const isHere = (page: PageDef, path: string) => [page.to!, ...(page.under ?? [])].some((at) => inside(path, at));
