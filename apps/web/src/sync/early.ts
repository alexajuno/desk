import { toJS, when } from "mobx";
import { holdKept } from "../api/page";
import { frame, type FrameData } from "../store/frame";
import { issues, type Rows } from "../store/issues";
import { keep, kept, type Kept } from "./kept";

interface KeptStart extends Kept { log: string; seq: number; rows: Rows; frame: FrameData | null }

const START = "start";
const SETTLE = 1000;
const EACH = 5 * 60_000;

async function draw() {
  const [had] = await Promise.all([kept<KeptStart>("rows", START), holdKept("/api/settings")]);
  if (!had) return void localStorage.removeItem("start");
  issues.draw(had.rows, had.log, had.seq);
  if (had.frame && !frame.data) frame.take(had.frame);
}

export const drawn = draw().catch((error) => {
  localStorage.removeItem("start");
  console.error("the rows kept", error);
});

export const lastKept = (): string => localStorage.start ?? "";

const nameOf = (log: string, seq: number) => `log=${encodeURIComponent(log)}&since=${seq}`;

async function save() {
  const { log, seq } = issues, name = nameOf(log, seq);
  if (seq < 0 || !log || localStorage.start === name) return;
  await keep<KeptStart>("rows", { key: START, at: Date.now(), log, seq, rows: issues.rows, frame: toJS(frame.data) });
  localStorage.start = name;
}

export function keepEarly() {
  when(() => issues.seq >= 0 && issues.connected, () => setTimeout(() => requestIdleCallback(() => void save()), SETTLE));
  setInterval(() => requestIdleCallback(() => void save()), EACH);
  document.addEventListener("visibilitychange", () => { if (document.hidden) void save(); });
}
