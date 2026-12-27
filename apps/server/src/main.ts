import { Server } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import v8 from "node:v8";
import { runInNewContext } from "node:vm";
import type { FastifyListenOptions } from "fastify";
import { create } from "./app.ts";
import * as changes from "./changes.ts";
import * as chats from "./chats.ts";
import { LISTEN_FD, PORT, TEST } from "./config.ts";
import * as db from "./db.ts";
import * as extensions from "./extensions.ts";
import * as follows from "./follows.ts";
import * as hosted from "./hosted.ts";
import * as harness from "./harness.ts";
import * as idle from "./idle.ts";
import * as silence from "./silence.ts";
import * as inbox from "./inbox.ts";
import * as inboxItems from "./inboxitems.ts";
import * as store from "./issues.ts";
import * as models from "./models.ts";
import * as opened from "./opened.ts";
import * as pins from "./pins.ts";
import * as testdesks from "./testdesks.ts";
import * as pages from "./pages.ts";
import * as sessions from "./sessions.ts";
import * as settings from "./settings.ts";
import * as sync from "./sync.ts";
import * as journal from "./journal.ts";
import * as sudo from "./sudo.ts";
import * as teammates from "./teammates.ts";
import * as turns from "./turns.ts";
import * as waits from "./waits.ts";
import * as web from "./web.ts";

await db.open();
// The database is the record, with no file written out beside it: once, the old issue.md, team.md, project.md, plan.md and result.md go.
const gone = await store.leaveFiles();
if (gone) console.log(`desk removed ${gone} files its database now holds`);
await chats.readIn();
const renamed = await store.renameAll(); // once: after the chats, which follow their issues
if (renamed) console.log(`desk gave ${renamed} issues the slug their title makes now`);
await settings.open();
harness.start();
await pins.open();
await models.open();
await turns.load(); // what each session does, as the session host last told desk
await inbox.load();
await inboxItems.load();
const app = await create();
await sync.start();
await follows.open();
void waits.open();
teammates.start();
chats.watchTitles();
changes.start();
opened.start();
if (!TEST) idle.start();
if (!TEST) void journal.start().catch((error) => console.error("desk: following sudo in the journal", error));
silence.start();
// Once a host's code lands, a host of it starts beside the older one, at once, so that no new chat waits for its start
// (1 Nov: "i start a new chat from ctrl shift o and there was a few seconds delay"); the older one quits once it holds
// no session (hosted.ts).
const keepCurrent = () => void hosted.keepCurrent().catch(() => {});
keepCurrent();
setInterval(keepCurrent, 10_000);
// After the sync, which takes what the extensions show (extensions.ts).
await extensions.start();
testdesks.start(); // takes back each test desk its session is done with

const LAST_ANSWERS = 300;
let stopping = false;
app.server.prependListener("request", (_req, res) => { if (stopping) res.setHeader("connection", "close"); });
async function stop() {
  if (stopping) return;
  stopping = true;
  Server.prototype.close.call(app.server);
  await sleep(LAST_ANSWERS);
  // Sockets stay open as long as a tab does: close them, and the pages reconnect to the desk that comes next.
  sync.closeAll();
  sudo.letGo();
  journal.stop();
  turns.stop();
  idle.stop();
  silence.stop();
  follows.close();
  waits.close();
  const late = setTimeout(() => process.exit(0), 2000);
  try {
    await app.close();
    await db.close();
  } finally {
    clearTimeout(late);
    process.exit(0);
  }
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

web.takeBuild();
const host = process.env.HOST ?? "127.0.0.1";
await app.listen(LISTEN_FD === null ? { port: PORT, host } : ({ fd: LISTEN_FD, host } as FastifyListenOptions));
console.log(`desk on http://127.0.0.1:${PORT}`);
// V8 gives its garbage back only after a full collection, which it runs once its old space fills, and a quiet desk
// rarely fills it: on 8 Nov desk sat at about 390 MB, 230 of them garbage and room V8 kept, and 160 after one
// collection. One each minute takes 7 to 9 ms.
v8.setFlagsFromString("--expose-gc");
setInterval(runInNewContext("gc") as () => void, 60_000).unref();
// desk answers nothing while its one thread is busy, such as reading a long chat's transcript (live.ts): a hold long
// enough to feel goes to the log, beside any slow open it explains.
const TICK = 250, HELD = 1000; // ms
let ticked = performance.now();
setInterval(() => {
  const at = performance.now(), held = at - ticked - TICK;
  ticked = at;
  if (held > HELD) console.log(`desk was busy for ${(held / 1000).toFixed(1)} s`);
}, TICK).unref();
// The Sessions menu's search reads the prompts written while desk was down, or all of them into a new database.
void sessions.index();
