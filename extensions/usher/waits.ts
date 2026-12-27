import { homedir } from "node:os";
import { join } from "node:path";
import type { Follow, Waits, Wake } from "desk";
import { Listing } from "./listing.ts";

const LATE = 15_000;

type Of<T> = T & { session: string };

const text = (v: unknown) => (typeof v === "string" ? v : "");

export interface Told {
  command(): string;
  laterCommand(): string;
  changed(): void;
}

export class Usher {
  readonly follows: Listing<Of<Follow>>;
  readonly wakes: Listing<Of<Wake>>;

  constructor({ command, laterCommand, changed }: Told) {
    this.follows = new Listing({
      command, changed,
      list: ["follow", "--all", "--json"],
      folder: process.env.USHER_STATE || join(homedir(), ".local/state/usher"),
      file: /^threads\.json$/,
      read: ({ session, link, name }) => (text(session) && text(link) ? [{ session: text(session), link: text(link), name: text(name) }] : []),
    });
    this.wakes = new Listing({
      command: laterCommand, changed,
      list: ["list", "--json"],
      folder: join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "later"),
      file: /\.json$/,
      read: ({ session, name, next, every, sending, failed, message }) => (text(session) && text(name)
        ? [{ session: text(session), name: text(name), next: typeof next === "number" ? next * 1000 : null, repeats: every === true, sending: sending === true, failed: failed === true, message: text(message) }] : []),
      again: (rows) => Math.min(...rows.filter((w) => w.next || !w.failed).map((w) => LATE + Math.max((w.next ?? 0) - Date.now(), 0))),
    });
  }

  waits(): Map<string, Waits> {
    const by = new Map<string, Waits>();
    const at = (session: string) => by.get(session) ?? by.set(session, { follows: [], wakes: [] }).get(session)!;
    for (const { session, ...follow } of this.follows.rows) at(session).follows.push(follow);
    for (const { session, ...wake } of this.wakes.rows) at(session).wakes.push(wake);
    return by;
  }

  look = () => Promise.all([this.follows.look(), this.wakes.look()]);

  async unfollow(link: string) {
    await this.follows.run("unfollow", link);
    await this.follows.look();
  }

  async cancelWake(name: string) {
    await this.wakes.run("rm", name);
    await this.wakes.look();
  }

  stop() {
    this.follows.stop();
    this.wakes.stop();
  }
}
