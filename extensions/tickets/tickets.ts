export type Ticket = { key: string; title: string; link: string };
export type Warning = { short: string; fix: string };
type Seen = { search: string; keys: string[] };

export type Desk = {
  setting(name: "search" | "message"): string;
  site(): string;
  test(): boolean;
  search(jql: string, changed: string[]): Promise<Ticket[]>;
  followed(): Promise<string[]>;
  catchUp(threads: string[]): Promise<unknown>;
  busy(thread: string): boolean;
  start(start: { message: string; title: string; threads: string[] }): Promise<unknown>;
  state: { get<T>(key: string, fallback?: T): T | undefined; update(key: string, value: unknown): Promise<void> };
  warn(warning: Warning | null): void;
  log(line: string): void;
};

const SEARCH = 'assignee = currentUser() AND status = "QA Review"';
const MESSAGE = "{link}";
const AT_ONCE = 3;
const EVERY = 60_000;
const MOST = 15 * 60_000;
const FIRST = 5_000;

const thread = (key: string) => `jira:${key}`;

const local = (site: string) => URL.canParse(site) && new URL(site).hostname === "127.0.0.1";

const fill = (message: string, ticket: Ticket) =>
  message.replace(/\{(key|link|title)\}/g, (_, name: "key" | "link" | "title") => ticket[name]);

export class Tickets {
  readonly #desk: Desk;
  #failures = 0;
  #startFailed = false;
  #stopped = false;
  #again = false;
  #held = false;
  #changed = new Set<string>();
  #timer: NodeJS.Timeout | undefined;
  #looking: Promise<number | null> | null = null;

  constructor(desk: Desk) {
    this.#desk = desk;
  }

  begin() {
    this.#wait(FIRST);
  }

  renewed() {
    this.#failures = 0;
    this.#soon();
  }

  told(keys: string[]) {
    for (const key of keys) {
      this.#changed.delete(key);
      this.#changed.add(key);
    }
    this.#soon();
  }

  ended(threads: string[]) {
    if (this.#desk.state.get<string[]>("started", [])!.some((k) => threads.includes(thread(k)))) this.freed();
  }

  freed() {
    if (this.#held || this.#looking) this.#soon();
  }

  async stop() {
    this.#stopped = true;
    clearTimeout(this.#timer);
    await this.#looking;
  }

  async forget() {
    await this.#desk.state.update("seen", null);
    await this.#desk.state.update("told", false);
  }

  look(): Promise<number | null> {
    this.#looking ??= this.#look().catch((error) => this.#failed(error)).finally(() => (this.#looking = null));
    return this.#looking;
  }

  #soon() {
    if (this.#looking) this.#again = true;
    else this.#wait(0);
  }

  #wait(ms: number | null) {
    clearTimeout(this.#timer);
    if (this.#stopped || ms === null) return;
    this.#timer = setTimeout(() => void this.look().then((next) => {
      this.#wait(this.#again ? 0 : next);
      this.#again = false;
    }), ms);
  }

  async #look(): Promise<number | null> {
    const desk = this.#desk;
    if (desk.test() && !local(desk.site())) return EVERY;
    if (this.#changed.size && !desk.state.get("told")) await desk.state.update("told", true);
    const search = desk.setting("search").trim() || SEARCH;
    await this.#take(search, await desk.search(search, [...this.#changed]));
    const followed = await desk.followed();
    if (followed.length) await desk.catchUp(followed);
    this.#failures = 0;
    desk.warn(null);
    return desk.state.get("told") && !this.#startFailed ? null : EVERY;
  }

  async #take(search: string, found: Ticket[]) {
    const desk = this.#desk;
    const keys = found.map((t) => t.key), kept = desk.state.get<Seen | null>("seen");
    this.#held = false;
    if (kept?.search !== search) {
      await desk.state.update("seen", { search, keys });
      return;
    }
    const seen = new Set(kept.keys.filter((k) => keys.includes(k)));
    const followed = new Set(await desk.followed());
    const mine = new Set(desk.state.get<string[]>("started", [])!.filter((k) => followed.has(thread(k))));
    let running = [...mine].filter((k) => desk.busy(thread(k))).length, failed = false;
    for (const ticket of found) {
      if (this.#stopped) break;
      if (seen.has(ticket.key)) continue;
      if (!followed.has(thread(ticket.key))) {
        if (running >= AT_ONCE) {
          this.#held = true;
          continue;
        }
        mine.add(ticket.key);
        await desk.state.update("started", [...mine]);
        try {
          await desk.start({ message: fill(desk.setting("message").trim() || MESSAGE, ticket), title: `${ticket.key} ${ticket.title}`, threads: [thread(ticket.key)] });
        } catch (error) {
          if (!this.#startFailed) desk.log(`tickets: a chat would not start, ${(error as Error).message}`);
          this.#startFailed = failed = true;
          break;
        }
        running++;
      }
      seen.add(ticket.key);
      await desk.state.update("seen", { search, keys: [...seen] });
    }
    if (!failed) this.#startFailed = false;
    await desk.state.update("seen", { search, keys: [...seen] });
  }

  #failed(error: unknown): number {
    const message = error instanceof Error ? error.message : "";
    const status = /^Jira answered (\d{3})\b/.exec(message)?.[1];
    const unset = message.startsWith("Jira is not set up");
    if (status === "401") this.#desk.warn({ short: "Jira refused the login", fix: "Check jira.email and what jira.tokenCommand prints, in desk’s settings.json." });
    else if (status === "400") this.#desk.warn({ short: "Jira refused the search", fix: "Fix the JQL in tickets.search, on the Tickets page under Extensions." });
    else if (unset) this.#desk.warn({ short: "Jira is not set up", fix: message });
    if (++this.#failures === 1) this.#desk.log(`tickets: the look failed, ${status || unset ? message : "Jira or its token command did not answer"}`);
    return Math.min(EVERY * 2 ** this.#failures, MOST);
  }
}
