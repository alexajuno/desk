import { execFile } from "node:child_process";
import { type FSWatcher, watch } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const ANSWERS = 20_000;
const SETTLES = 1_000;
const LONGEST = 10 * 60_000;

export interface Problem {
  missing: boolean;
  said: string;
}

export interface Program<T> {
  command(): string;
  list: string[];
  read(row: Record<string, unknown>): T[];
  folder: string;
  file: RegExp;
  again?(rows: T[]): number;
  changed(): void;
}

const pathOf = (command: string) => (command.startsWith("~/") ? join(homedir(), command.slice(2)) : command);

export class Listing<T> {
  rows: T[] = [];
  problem: Problem | null = null;
  readonly #program: Program<T>;
  #next: NodeJS.Timeout | undefined;
  #settling: NodeJS.Timeout | undefined;
  #watcher: FSWatcher | null = null;
  #looking: Promise<void> | null = null;
  #asked = false;
  #stopped = false;

  constructor(program: Program<T>) {
    this.#program = program;
  }

  look(): Promise<void> {
    this.#asked = true;
    this.#looking ??= this.#untilRead().finally(() => (this.#looking = null));
    return this.#looking;
  }

  async run(...args: string[]) {
    try {
      return (await exec(pathOf(this.#program.command()), args, { timeout: ANSWERS, maxBuffer: 16 * 1024 ** 2 })).stdout;
    } catch (error) {
      const { code, stderr, message } = error as { code?: unknown; stderr?: string; message: string };
      const missing = code === "ENOENT";
      throw Object.assign(new Error(missing ? `There is no program ${this.#program.command()}` : stderr?.trim().split("\n").at(-1) || message), { missing });
    }
  }

  stop() {
    this.#stopped = true;
    clearTimeout(this.#next);
    clearTimeout(this.#settling);
    this.#watcher?.close();
  }

  async #untilRead() {
    while (this.#asked && !this.#stopped) {
      this.#asked = false;
      this.#watch();
      await this.#read();
    }
    clearTimeout(this.#next);
    if (!this.#stopped) this.#next = setTimeout(() => void this.look(), Math.min(this.#program.again?.(this.rows) ?? LONGEST, LONGEST));
  }

  async #read() {
    try {
      this.rows = (JSON.parse(await this.run(...this.#program.list)) as Record<string, unknown>[]).flatMap(this.#program.read);
      this.problem = null;
    } catch (error) {
      const { message, missing = false } = error as Error & { missing?: boolean };
      if (missing) this.rows = [];
      if (this.problem?.said !== message) console.error(`desk: usher's extension, ${message}`);
      this.problem = { missing, said: message };
    }
    if (!this.#stopped) this.#program.changed();
  }

  #watch() {
    this.#watcher?.close();
    this.#watcher = null;
    try {
      this.#watcher = watch(this.#program.folder, (_, name) => { if (name && this.#program.file.test(name)) this.#settle(); });
      this.#watcher.on("error", () => {});
    } catch {
      return;
    }
  }

  #settle() {
    clearTimeout(this.#settling);
    if (!this.#stopped) this.#settling = setTimeout(() => void this.look(), SETTLES);
  }
}
