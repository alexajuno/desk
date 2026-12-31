import { toJS, when } from "mobx";
import { frame, type FrameData } from "../store/frame";
import { synced, type Rows } from "../store/synced";
import { keep, kept, type Kept } from "./kept";

interface KeptStart extends Kept { log: string; seq: number; rows: Rows; frame: FrameData | null }

const START = "start";
const SETTLE = 1000;
const EACH = 5 * 60_000;

async function draw() {
  const had = await kept<KeptStart>("rows", START);
  if (!had) return void localStorage.removeItem("start");
  synced.draw(had.rows, had.log, had.seq);
  if (had.frame && !frame.data) frame.take(had.frame);
}

export const drawn = draw().catch((error) => {
  localStorage.removeItem("start");
  console.error("the rows kept", error);
});

export const lastKept = (): string => localStorage.start ?? "";

const nameOf = (log: string, seq: number) => `log=${encodeURIComponent(log)}&since=${seq}`;

async function save() {
  const { log, seq } = synced, name = nameOf(log, seq);
  if (seq < 0 || !log || localStorage.start === name) return;
  await keep<KeptStart>("rows", { key: START, at: Date.now(), log, seq, rows: synced.rows, frame: toJS(frame.data) });
  localStorage.start = name;
}

export function keepEarly() {
  when(() => synced.seq >= 0 && synced.connected, () => setTimeout(() => requestIdleCallback(() => void save()), SETTLE));
  setInterval(() => requestIdleCallback(() => void save()), EACH);
  document.addEventListener("visibilitychange", () => { if (document.hidden) void save(); });
}
