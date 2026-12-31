import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export class TestRepo {
  readonly root = mkdtempSync(join(tmpdir(), "desk-changes-"));
  readonly top = join(this.root, "app");
  private clock = Math.floor(Date.now() / 1000) - 86_400;

  constructor() {
    mkdirSync(this.top);
    this.git("init", "-q", "-b", "main");
  }

  git(...args: string[]): string {
    return this.in(this.top, ...args);
  }

  in(cwd: string, ...args: string[]): string {
    const date = `@${this.clock} +0000`;
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } }).trim();
  }

  write(path: string, text: string, top = this.top) {
    mkdirSync(dirname(join(top, path)), { recursive: true });
    writeFileSync(join(top, path), text);
  }

  commit(title: string, files: Record<string, string>, top = this.top): string {
    this.clock += 60;
    for (const [path, text] of Object.entries(files)) this.write(path, text, top);
    this.in(top, "add", "-A");
    this.in(top, "commit", "-q", "-m", title);
    return this.in(top, "rev-parse", "HEAD");
  }

  merge(ref: string, top = this.top): string {
    this.clock += 60;
    this.in(top, "merge", "-q", "--no-ff", "-m", `merge ${ref}`, ref);
    return this.in(top, "rev-parse", "HEAD");
  }

  blob(ref: string, path: string): string {
    return this.git("rev-parse", `${ref}:${path}`);
  }

  drop() {
    if (this.root.startsWith(join(tmpdir(), "desk-changes-"))) rmSync(this.root, { recursive: true, force: true });
  }
}

export const numbered = (n: number, change: Record<number, string> = {}) =>
  Array.from({ length: n }, (_, i) => change[i + 1] ?? `line ${i + 1}`).join("\n") + "\n";
