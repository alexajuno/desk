import { makeAutoObservable, observableRef, runInAction } from "mobx";
import { postJson, reason } from "../api/http";
import { extensions } from "../store/extensions";
import { toast } from "../ui/toast";

export type Said = "accept" | "refuse" | null;
export interface Decision { id: number; kind: string; title: string; why: string; said: Said; accept: string; refuse: string; done: string; after: string }

export const API = "/api/pages/keeper";

class KeeperStore {
  decision: Decision | null = null;
  next: string | null = null;

  constructor() { makeAutoObservable(this, { decision: observableRef }); }

  get known() { return extensions.pages !== null; }
  get on() { return extensions.pages?.some((p) => p.id === "keeper") ?? false; }

  async load() {
    const res = await fetch(`${API}/decision${location.search}`).catch(() => null);
    const found = res?.ok ? ((await res.json().catch(() => null)) as { decision: Decision | null; next: string } | null) : null;
    if (found) runInAction(() => { this.decision = found.decision; this.next = found.next; });
  }

  async answer(said: Said) {
    const was = this.decision;
    if (!was) return;
    this.decision = { ...was, said };
    const res = await postJson(`${API}/answer`, { id: was.id, said }).catch(() => null);
    if (res?.ok) return;
    runInAction(() => { this.decision = was; });
    toast(res ? await reason(res) : "desk is not answering.");
  }
}

export const keeper = new KeeperStore();
