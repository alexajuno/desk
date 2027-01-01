// Where desk keeps things. The data lives outside the code repo (DESK_DATA, default ~/.local/share/desk), so working on
// desk's code in a worktree, or merging it, never touches it.
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const expand = (path: string) => (path.startsWith("~") ? join(homedir(), path.slice(1)) : path);

export const HOME = homedir();
export const tilde = (path: string) => (path.startsWith(HOME) ? `~${path.slice(HOME.length)}` : path);
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];
export const DATA_DIR = resolve(expand(process.env.DESK_DATA ?? "~/.local/share/desk"));
export const TRASH_DIR = join(DATA_DIR, "trash");
export const UPLOADS_DIR = join(DATA_DIR, "uploads"); // the files attached in a composer, by session (uploads.ts)
// The database, beside the data it holds: SQLite's file, in DATA_DIR/.db.
export const DB_FILE = resolve(expand(process.env.DESK_DB ?? join(DATA_DIR, ".db", "desk.sqlite")));
// The code repo: apps/server/src is three levels under it.
export const REPO = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
export const PORT = Number(process.env.PORT ?? 8790);
export const LISTEN_FD = Number(process.env.LISTEN_FDS) > 0 ? 3 : null;
for (const name of ["LISTEN_FDS", "LISTEN_PID", "LISTEN_FDNAMES"]) delete process.env[name];
// One more name desk answers at, a bare host name of the user's own that a reverse proxy on this machine serves over
// HTTPS (app.ts). It comes from the environment, since this repo is public.
export const DESK_NAME = process.env.DESK_NAME?.trim().toLowerCase() || null;
// Which desk this is: main, the one the user works in, or test, a test copy (testcopies.ts) that runs a branch on a copy
// of the data and leaves the user's things alone
// (2 Nov: "usually people name it app environment = prod, local ... here probably we have main and test").
export const ENV = process.env.DESK_ENV === "test" ? "test" : "main";
export const TEST = ENV === "test";
// Whether desk checks a link with Jira or GitHub as it is attached, reads a thread whole and asks GitHub which pull
// request a command opened: the user's desk does, and a test copy only when told with DESK_CONNECT=1. DESK_CONNECT=0
// keeps any desk from those.
export const CONNECT = process.env.DESK_CONNECT ? process.env.DESK_CONNECT === "1" : !TEST;
// What marks a Claude session as one of the user's desk's: the follow skill's hook skips the other SDK sessions.
export const CHAT_ENV: Record<string, string> = TEST ? {} : { DESK_CHAT: "1" };
