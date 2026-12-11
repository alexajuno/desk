import { execFile } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import * as chats from "./chats.ts";
import { CONNECT, TEST } from "./config.ts";
import { sql } from "./db.ts";
import * as github from "./github.ts";
import * as settings from "./settings.ts";

const URL_NAME = "github.events.url";
const TOKEN_NAME = "github.events.tokenCommand";
const META = "github events";
const FIRST = 1000;
const MOST = 60_000;
const SILENT = 70_000;
const COVERED = 50 * 60_000;
const NOTED = 10_000;

interface State {
  url: string;
  repos: string[];
  last: string;
  seen: number;
}

let state: State = { url: "", repos: [], last: "", seen: 0 };
let noted = 0;
let token: string | null = null;
let running: AbortController | null = null;
let queue: Promise<void> = Promise.resolve();
let said = "";

const configured = () => String(settings.value(URL_NAME) ?? "").trim();
const local = (url: string) => ["127.0.0.1", "localhost"].includes(URL.parse(url)?.hostname ?? "");
const wanted = (url: string) => url !== "" && (TEST ? local(url) : CONNECT);

export function covers(repo: string): boolean {
  const url = configured();
  return wanted(url) && state.url === url && Date.now() - state.seen < COVERED && state.repos.includes(repo.toLowerCase());
}

async function keep() {
  noted = Date.now();
  await sql().query("insert into meta values ($1, $2) on conflict (name) do update set value = excluded.value", [META, JSON.stringify(state)]);
}

async function bearer(): Promise<string> {
  const command = settings.value(TOKEN_NAME);
  if (token === null && typeof command === "string" && command) {
    const { stdout } = await promisify(execFile)("sh", ["-c", command], { timeout: 30_000 });
    token = stdout.trim();
  }
  return token ?? "";
}

async function handle(data: string, id: string, stop: AbortSignal) {
  if (stop.aborted) return;
  try {
    await github.takeHook(JSON.parse(data), chats.attached(), (thread) => chats.follower(thread)?.id ?? null);
    if (id && !stop.aborted) {
      state.last = id;
      await keep();
    }
  } catch (error) {
    console.error(`github: taking the event ${id}, ${(error as Error).message.split("\n")[0]}`);
  }
}

async function connect(url: string, stop: AbortSignal, greeted: () => void) {
  const silent = new AbortController();
  const timer = setTimeout(() => silent.abort(new Error(`nothing came for ${SILENT / 1000} s`)), SILENT);
  let hello = false;
  try {
    const bearing = await bearer();
    const headers: Record<string, string> = { accept: "text/event-stream" };
    if (bearing) headers.authorization = `Bearer ${bearing}`;
    if (state.last) headers["last-event-id"] = state.last;
    const response = await fetch(url, { headers, signal: AbortSignal.any([stop, silent.signal]) });
    if (response.status === 401) token = null;
    if (!response.ok || !response.body) throw new Error(`it answered ${response.status}`);
    let rest = "", event = "", id = "", data: string[] = [];
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      timer.refresh();
      const lines = (rest + chunk).split("\n");
      rest = lines.pop()!;
      for (const line of lines.map((l) => l.replace(/\r$/, ""))) {
        if (line) {
          const [, field, value] = /^([^:]*):? ?(.*)$/.exec(line)!;
          if (field === "event") event = value;
          else if (field === "id") id = value;
          else if (field === "data") data.push(value);
          continue;
        }
        if (event === "hello") {
          state.repos = (JSON.parse(data.join("\n")).repos as string[]).map((r) => r.toLowerCase());
          state.seen = Date.now();
          await keep();
          hello = true;
          said = "";
          greeted();
          console.log(`github: the events stream is connected, ${state.repos.length} repositories`);
        } else if (event === "github") {
          const [body, at] = [data.join("\n"), id];
          queue = queue.then(() => handle(body, at, stop));
        }
        [event, id, data] = ["", "", []];
      }
      if (hello) {
        state.seen = Date.now();
        if (state.seen - noted > NOTED) await keep();
      }
    }
    throw new Error("it ended");
  } finally {
    clearTimeout(timer);
    if (hello && !stop.aborted) await keep();
  }
}

async function hold(url: string, stop: AbortSignal) {
  let wait = FIRST;
  while (!stop.aborted) {
    try {
      await connect(url, stop, () => (wait = FIRST));
    } catch (error) {
      const why = (error as Error).message.split("\n")[0];
      if (!stop.aborted && why !== said) console.error(`github: the events stream, ${why}`);
      said = why;
    }
    await queue;
    await sleep(wait, undefined, { signal: stop }).catch(() => {});
    wait = Math.min(wait * 2, MOST);
  }
}

function follow() {
  stop();
  token = null;
  said = "";
  const url = configured();
  if (!wanted(url)) return;
  if (state.url !== url) state = { url, repos: [], last: "", seen: 0 };
  running = new AbortController();
  void hold(url, running.signal).catch((error) => console.error("github: the events stream", error));
}

export async function start() {
  const row = (await sql().query<{ value: string }>("select value from meta where name = $1", [META])).rows[0];
  if (row) state = JSON.parse(row.value);
  settings.onChange((names) => {
    if (names.includes(URL_NAME) || names.includes(TOKEN_NAME)) follow();
  });
  follow();
}

export function stop() {
  running?.abort();
  running = null;
}
