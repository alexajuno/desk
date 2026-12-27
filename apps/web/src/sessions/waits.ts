import { makeAutoObservable } from "mobx";
import type { LinkedThread } from "../issues/linked";

export interface Wake { name: string; next: number; message: string }

export class Waits {
  constructor(public follows: LinkedThread[], public wakes: Wake[]) { makeAutoObservable(this); }

  get some() { return this.follows.length + this.wakes.length > 0; }

  unfollow(t: LinkedThread) { this.follows = this.follows.filter((x) => x !== t); }

  cancel(w: Wake) { this.wakes = this.wakes.filter((x) => x !== w); }
}

// The mock-up's one fixture, until an extension gives these lists.
const inDays = (days: number, hour: number) => new Date(new Date().setHours(hour, 0, 0, 0) + days * 86400_000).getTime();
const mock = new Waits(
  [
    { id: "jira:SHOP-12", chat: null, source: "jira", group: "issue", name: "SHOP-12", title: "Orders over 100 items time out", url: "https://example.com/SHOP-12" },
    { id: "github:acme:shop:48", chat: null, source: "github", group: "pr", name: "acme/shop#48", title: "save large orders in batches", state: "draft", url: "https://example.com/48" },
  ],
  [{ name: "check-the-first-batch", next: inDays(1, 9), message: "Read the first night's batch and say how long it took." }],
);
export const waitsOf = (_session: string) => mock;
