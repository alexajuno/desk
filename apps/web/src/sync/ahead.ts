import { reaction } from "mobx";
import { keepPage } from "../api/page";
import { isOpen, type KeptChat } from "../sessions/live";
import { frame } from "../store/frame";
import { issues } from "../store/issues";
import { keep, kept } from "./kept";

const MOST = 12;
const SETTLE = 3000;
const QUIET = 2000;

let touchedAt = 0;
for (const kind of ["pointerdown", "keydown", "wheel", "touchmove"]) addEventListener(kind, () => { touchedAt = performance.now(); }, { capture: true, passive: true });

const quiet = async () => {
  for (let left = touchedAt + QUIET - performance.now(); left > 0; left = touchedAt + QUIET - performance.now()) await new Promise((r) => setTimeout(r, left));
  await new Promise((r) => requestIdleCallback(r));
};

interface Next { session: string; at: number; slug: string | null }

function next(): Next[] {
  if (issues.seq < 0 || !frame.data) return [];
  const working = new Set(frame.data.sessions.map((s) => s.session)), had = new Set<string>();
  return [
    ...[...issues.inbox.values()].filter((r) => r.session && !r.gone).map((r) => ({ session: r.session!, at: r.at * 1000, slug: r.issue ? r.slug : null })),
    ...[...frame.data.pinned, ...frame.data.chats].map((c) => ({ session: c.session, at: c.active ?? 0, slug: c.issue?.slug ?? null })),
  ].filter((n) => !working.has(n.session)).sort((a, b) => b.at - a.at).filter((n) => !had.has(n.session) && had.add(n.session)).slice(0, MOST);
}

const ask = async <T>(url: string): Promise<T | null> => {
  const res = await fetch(url, { cache: "no-store", priority: "low" }).catch(() => null);
  return res?.ok ? ((await res.json()) as T) : null;
};

async function fetchAhead({ session, at, slug }: Next) {
  if (isOpen(session)) return;
  const had = await kept<KeptChat>("chats", session);
  if (had && had.at >= at) return;
  const end = await ask<Omit<KeptChat, "key" | "at">>(`/api/live/${session}/end`);
  if (end) await keep<KeptChat>("chats", { key: session, at: Date.now(), ...end });
  const page = `/api/page/issue/${slug}`, drawn = slug ? await ask(page) : null;
  if (drawn) await keepPage(page, drawn);
}

export function startAhead() {
  let running = false, again = false;
  const run = async () => {
    if (document.hidden) return;
    if (running) return void (again = true);
    running = true;
    do {
      again = false;
      for (const one of next()) {
        await quiet();
        await fetchAhead(one);
      }
    } while (again);
    running = false;
  };
  reaction(() => next().map((n) => `${n.session}:${n.at}`).join(" "), (list) => { if (list) void run(); }, { delay: SETTLE });
  document.addEventListener("visibilitychange", () => void run());
}
