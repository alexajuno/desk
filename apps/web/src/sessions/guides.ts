import type { Store } from "luic";
import { observable, runInAction } from "mobx";
import type { ReactNode } from "react";

export interface About { id: string; label: string; ask?: string }

export interface Guide {
  agent: string;
  about: Store<About[]>;
  word: (text: string, about: About[]) => string;
  read: (text: string) => { text: string; about: About[] };
  outcome: (tool: string, said: string) => ReactNode;
  settled: () => void;
}

const guides = observable.map<string, Guide>([], { deep: false });

export function guide(g: Guide) {
  runInAction(() => guides.set(g.agent, g));
  return () => runInAction(() => { if (guides.get(g.agent) === g) guides.delete(g.agent); });
}

export const guideOf = (agent: string | null | undefined) => (agent ? guides.get(agent) : undefined);
