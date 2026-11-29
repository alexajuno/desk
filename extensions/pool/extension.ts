// pool, the daemon that decides when an agent session may start (~/projects/pool, a service of its own on 127.0.0.1:7790),
// as desk's extension: "pool itself has to be run at system level, and extension is just a way to connect to it" (the
// user, 29 Nov). Its room for new sessions sits in the status bar, as pool's `GET /room` gives it ("i think it's best to
// just show the room that pool allows", the user, 15 Nov); its settings are desk's, pool.* in settings.json, which this
// writes into pool's own pool.json as they change, and pool reads that again as it changes (its watchConfig).
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import * as desk from "desk";

const POOL = process.env.POOL_URL ?? "http://127.0.0.1:7790";
const CONFIG = join(process.env.POOL_CONFIG ?? join(homedir(), ".config", "pool"), "pool.json"); // as pool finds it (its spec.ts)
const KEYS = ["floor", "pressure", "idle", "rules"] as const; // pool.json's names, each pool.<name> among desk's settings
const EVERY = 10_000; // ms between readings of the room
// A missed reading leaves the last numbers up; only once pool has not answered for this long are they no longer true.
const STALE_AFTER = 3 * 60_000;
const GB = 1024 ** 3;

interface Room {
  room: number; // GB pool can give new sessions now: free memory above its floor, less what running sessions may still grow into and what its rules keep
  floor: number; // GB
  waiting: number; // sessions in pool's line
  brake: string | null; // why pool holds new sessions back, or null while it does not
}

export async function activate(context: desk.ExtensionContext) {
  const item = desk.window.createStatusBarItem(desk.StatusBarAlignment.Right, 100);
  item.name = "Pool";
  context.subscriptions.push(item);
  let last = 0, down = false; // when pool last answered; whether the log said it stopped
  const look = async () => {
    try {
      draw(item, parse(await (await fetch(`${POOL}/room`, { signal: AbortSignal.timeout(3000) })).json()));
      item.show();
      last = Date.now();
      if (down) console.log("desk: pool answers again");
      down = false;
    } catch (error) {
      if (!down) console.error("desk: reading pool", (error as Error).message);
      down = true;
      if (last && Date.now() - last > STALE_AFTER) {
        item.text = "no reading";
        item.color = undefined;
        item.tooltip = `Pool · not answering since ${new Date(last).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}; the last numbers are too old to show`;
      }
    }
  };
  await look();
  const timer = setInterval(look, EVERY);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });

  // A test desk leaves the user's pool.json alone, unless it was given one of its own.
  if (context.extensionMode === desk.ExtensionMode.Test && !process.env.POOL_CONFIG) return;
  await adopt();
  await write();
  context.subscriptions.push(desk.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration("pool")) void write();
  }));
}

// What pool's `GET /room` says (its README: numbers, in bytes and seconds, its shape kept within a version).
function parse(room: any): Room {
  const left = room?.memory?.room, floor = room?.memory?.floor;
  if (room?.version !== 2 || typeof left !== "number" || typeof floor !== "number") throw new Error("pool's /room has a shape desk does not read");
  return { room: left / GB, floor: floor / GB, waiting: Number(room.line?.length ?? 0), brake: typeof room.brake === "string" && room.brake ? room.brake : null };
}

// The room, amber while a session waits for it and red while the brake is on, with what it is in its tooltip.
function draw(item: desk.StatusBarItem, p: Room) {
  item.text = `${p.room.toFixed(1)} GB`;
  item.color = p.brake ? new desk.ThemeColor("statusBarItem.errorForeground") : p.waiting ? new desk.ThemeColor("statusBarItem.warningForeground") : undefined;
  const about = `Room for new sessions: what pool can give above its ${p.floor.toFixed(1)} GB floor, less what running sessions may still grow into and what its rules keep`;
  const waits = p.waiting ? `\n${p.waiting} ${p.waiting === 1 ? "session waits" : "sessions wait"} for it` : "";
  item.tooltip = p.brake ? `${about}\nBrake on: ${p.brake}` : about + waits;
}

async function pooljson(): Promise<Record<string, unknown>> {
  const text = await readFile(CONFIG, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "{}";
    throw error;
  });
  const value = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${CONFIG} is not a JSON object`);
  return value;
}

// Once, while desk's settings hold no pool.* yet: what pool.json set by hand becomes desk's, so that the first write
// keeps it.
async function adopt() {
  const config = desk.workspace.getConfiguration("pool");
  if (KEYS.some((k) => config.inspect(k).globalValue !== undefined)) return;
  try {
    const file = await pooljson();
    for (const k of KEYS) if (file[k] !== undefined) await config.update(k, file[k]);
  } catch (error) {
    console.error("desk: pool.json's settings stay out of desk's", (error as Error).message);
  }
}

// pool.json with each setting desk holds, and without each it does not, so that pool keeps its own default for it; any
// other name in it stays. Written only when that changes it, as pool reads it again on every write.
async function write() {
  try {
    const config = desk.workspace.getConfiguration("pool"), file = await pooljson(), next = { ...file };
    for (const k of KEYS) {
      const set = config.inspect(k).globalValue;
      if (set !== undefined && JSON.stringify(config.get(k)) === JSON.stringify(set)) next[k] = set;
      else delete next[k];
    }
    if (JSON.stringify(next) === JSON.stringify(file)) return;
    await mkdir(dirname(CONFIG), { recursive: true });
    await writeFile(`${CONFIG}.desk`, `${JSON.stringify(next, null, 2)}\n`);
    await rename(`${CONFIG}.desk`, CONFIG);
  } catch (error) {
    console.error("desk: writing pool.json", (error as Error).message);
  }
}
