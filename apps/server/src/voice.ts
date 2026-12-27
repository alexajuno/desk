import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { WebSocket } from "ws";
import * as settings from "./settings.ts";

const FAILED = 4001;
const UNSET = 4004;
const GRACE = 5000;
const REASON = 120;

const short = (why: string) => {
  let out = why;
  while (Buffer.byteLength(out) > REASON) out = out.slice(0, -1);
  return out;
};

export function connect(socket: WebSocket) {
  const command = settings.value("voice.command");
  if (typeof command !== "string" || !command.trim())
    return socket.close(UNSET, "Dictation is not set up: set voice.command in rein’s settings.json.");
  const child = spawn("sh", ["-c", command], { detached: true, stdio: "pipe" });
  let said = "", gone = false, killing: NodeJS.Timeout | undefined;
  child.stdin.on("error", () => {});
  child.stderr.on("data", (data: Buffer) => { said = (said + data).slice(-2000); });
  createInterface({ input: child.stdout }).on("line", (line) => {
    if (socket.readyState === socket.OPEN) socket.send(line);
  });
  child.on("error", (error) => socket.close(FAILED, short(error.message)));
  child.on("close", (code) => {
    gone = true;
    clearTimeout(killing);
    if (code) socket.close(FAILED, short(said.trim().split("\n").at(-1) || `voice.command ended with ${code}.`));
    else socket.close(1000);
  });
  socket.on("message", (data: Buffer, binary) => {
    if (binary && child.stdin.writable) child.stdin.write(data);
  });
  socket.on("close", () => {
    child.stdin.end();
    if (gone) return;
    killing = setTimeout(() => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {}
    }, GRACE);
  });
}
