import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { join } from "node:path";

const SERVER = join(import.meta.dirname, "engine", "server.py");
const FIRST = 500, LONGEST = 30_000;

export interface Engine { stop(): void }

export function run({ port, data, from, onUp }: { port: number; data?: string; from?: string; onUp: (url: string) => void }): Engine {
  let child: ChildProcess | null = null, timer: NodeJS.Timeout | null = null, wait = FIRST, stopped = false;
  const start = () => {
    timer = null;
    const mine = child = spawn("python3", [SERVER, "--port", String(port), "--with-desk", ...(from ? ["--copy-of", from] : [])], {
      stdio: ["pipe", "pipe", "inherit"],
      env: { ...process.env, DESK_URL: `http://127.0.0.1:${process.env.PORT ?? 8790}`, ...(data ? { KEEPER_DATA: data } : {}) },
    });
    mine.stdin!.on("error", () => {});
    createInterface({ input: mine.stdout! }).on("line", (line) => {
      const url = /^keeper on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line)?.[1];
      if (!url) return console.log(`keeper: ${line}`);
      wait = FIRST;
      onUp(url);
    });
    const over = (why: string) => {
      if (child !== mine) return;
      child = null;
      if (stopped) return;
      if (wait === FIRST) console.error(`desk: keeper's engine stopped, ${why}`);
      timer = setTimeout(start, wait);
      wait = Math.min(LONGEST, wait * 2);
    };
    mine.on("error", (error) => over(error.message));
    mine.on("exit", (code, signal) => over(signal ?? `exit ${code}`));
  };
  start();
  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      child?.stdin?.end();
      child?.kill();
    },
  };
}
