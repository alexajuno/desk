// desk's server: every address desk answers (ported from desk/app.py and its routers). The pages are the app's (apps/web), which
// asks /api/page/... for their data (pages.ts); the forms the pages post answer with a redirect that may carry ?msg=
// for the issue's page; the agents' JSON API is api.ts; the app's live sync is sync.ts.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import formbody from "@fastify/formbody";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import * as agents from "./agents.ts";
import * as api from "./api.ts";
import * as apps from "./apps.ts";
import * as chatclients from "./chatclients.ts";
import * as chats from "./chats.ts";
import * as customeditors from "./customeditors.ts";
import { CONNECT, HOME, PORT, TEST } from "./config.ts";
import * as fields from "./fields.ts";
import * as github from "./github.ts";
import * as jira from "./jira.ts";
import * as githubstream from "./githubstream.ts";
import * as store from "./issues.ts";
import { byRank, CLOSED } from "./issues.ts";
import * as land from "./land.ts";
import * as live from "./live.ts";
import * as models from "./models.ts";
import * as pages from "./pages.ts";
import * as periods from "./periods.ts";
import * as pins from "./pins.ts";
import * as push from "./push.ts";
import * as runner from "./runner.ts";
import * as changes from "./changes.ts";
import * as activity from "./activity.ts";
import * as comments from "./comments.ts";
import * as issuecomments from "./issuecomments.ts";
import * as extensions from "./extensions.ts";
import * as registry from "./registry.ts";
import * as roster from "./roster.ts";
import * as hosted from "./hosted.ts";
import { HttpError } from "./pages.ts";
import * as searchlog from "./searchlog.ts";
import * as sessions from "./sessions.ts";
import * as settings from "./settings.ts";
import * as notices from "./notices.ts";
import * as sync from "./sync.ts";
import * as sudo from "./sudo.ts";
import * as teammates from "./teammates.ts";
import * as threads from "./threads.ts";
import { tailnetName } from "./tailnet.ts";
import * as labels from "./labels.ts";
import * as transcript from "./transcript.ts";
import * as turns from "./turns.ts";
import * as wakes from "./wakes.ts";
import * as voice from "./voice.ts";
import * as web from "./web.ts";
import * as window from "./window.ts";

type Req = FastifyRequest<{ Params: Record<string, string>; Querystring: Record<string, string>; Body: Record<string, string> | undefined }>;

// An issue that closes, Done or Dropped by any path (Approve, the state menu, a session's own call, a parent's
// automation), closes its chats' sessions at once rather than idle for IDLE_CLOSE (host.ts), so the pool
// takes their lease back now: "after approval, the resource isn't released right away" (the user, 16 Nov), and "the
// rule might need to be broader? when status change too, not just the approve button" (the user, 16 Nov), on a Dropped
// issue whose session still ran. Their transcripts stay, and a message to a chat starts it again. One at work keeps its
// turn, such as a session dropping its own issue as a duplicate mid-turn, and closes once idle. Not awaited:
// told inside the write, and the host answers once the process ends, 15 s at most.
store.onClose((slugs) => {
  for (const chat of slugs.flatMap(chats.everyOfIssue)) {
    void (async () => {
      const row = await hosted.holds(chat.session);
      if (row && !row.working) await hosted.close(row.id);
    })().catch((error) => console.error("closing a closed issue's session", error));
  }
});

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

// Python's urlencode: each key and value quoted as quote_plus quotes them.
function urlencode(query: Record<string, string>): string {
  const quote = (s: string) => [...new TextEncoder().encode(s)].map((b) => {
    const c = String.fromCharCode(b);
    return /[A-Za-z0-9_.~-]/.test(c) ? c : b === 32 ? "+" : `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
  }).join("");
  return Object.entries(query).map(([k, v]) => `${quote(k)}=${quote(v)}`).join("&");
}

const cut = (text: string, n: number) => [...text].slice(0, n).join("");
const words = (text: string) => text.split(/\s+/).filter(Boolean).join(" ");

const hostname = (host: string) => {
  try {
    return new URL(`http://${host}`).hostname.replace(/^\[|\]$/g, "");
  } catch {
    return "";
  }
};

// Whether desk's own page sent the request: its Origin is the page's own address, on a loopback name or, through
// `tailscale serve`, over HTTPS on this machine's tailnet name (tailnet.ts). The agent's curl sends none.
function fromPage(req: FastifyRequest): boolean {
  const host = req.headers.host ?? "", name = hostname(host);
  if (LOOPBACK.has(name)) return req.headers.origin === `http://${host}`;
  return name === tailnetName() && req.headers.origin === `https://${host}`;
}

// The same for a WebSocket, whose peer must be loopback too, so neither another site nor a name rebound to 127.0.0.1
// gets in: a WebSocket is not bound by CORS.
function fromDesk(req: FastifyRequest): boolean {
  const peer = (req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
  return fromPage(req) && LOOPBACK.has(peer);
}

function fromClient(req: FastifyRequest, agent: string | null | undefined): boolean {
  const peer = (req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
  return LOOPBACK.has(peer) && LOOPBACK.has(hostname(req.headers.host ?? "")) && chatclients.from(agent, req.headers.origin);
}

function fromThisLaptop(req: FastifyRequest): boolean {
  const host = req.headers.host ?? "", peer = (req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
  return (host === `localhost:${PORT}` || host === `127.0.0.1:${PORT}`) && req.headers.origin === `http://${host}` && LOOPBACK.has(peer);
}

function namesThisMachine(req: FastifyRequest): boolean {
  const name = hostname(req.headers.host ?? "");
  return LOOPBACK.has(name) || name === tailnetName();
}

// To the issue, with a message; in the Inbox (inbox), to the issue open there.
function back(reply: FastifyReply, slug: string, message: string | null = null, trust = false, inbox = false) {
  const query: Record<string, string> = message ? { msg: cut(message, 300), ...(trust ? { trust: "1" } : {}) } : {};
  if (inbox) return reply.redirect(`/inbox?${urlencode({ i: slug, ...query })}`, 303);
  return reply.redirect(`/issue/${slug}` + (Object.keys(query).length ? `?${urlencode(query)}` : ""), 303);
}

// Back to the Inbox after acting on one of its notifications, as Linear moves on: the next one opens, the one below it,
// else the one above, and the note says in a toast what happened.
async function onward(reply: FastifyReply, before: string[], slug: string, note: string) {
  const now = new Set((await pages.notifications(await store.loadAll())).map((n) => n.slug));
  const at = before.includes(slug) ? before.indexOf(slug) : 0;
  const following = [...before.slice(at + 1), ...before.slice(0, at).reverse()].filter((s) => now.has(s));
  return reply.redirect(`/inbox?${urlencode({ ...(following.length ? { i: following[0] } : {}), note: cut(note, 300) })}`, 303);
}

const field = (req: Req, name: string, fallback: string | null = "") => {
  const value = req.body?.[name];
  if (typeof value === "string") return value;
  if (fallback === null) throw new HttpError(422, `${name} is required`, [{ type: "missing", loc: ["body", name], msg: "Field required", input: null }]);
  return fallback;
};

const rawQuery = (req: FastifyRequest) => {
  const at = req.url.indexOf("?");
  return at < 0 ? "" : req.url.slice(at + 1);
};

async function mustExist(slug: string, detail = "That issue is gone.") {
  if (!(await store.exists(slug))) throw new HttpError(404, detail);
}

// The value a page asked to set, as desk keeps it, or why it cannot be.
async function checked(i: store.Issue, name: string, given: string): Promise<string | null> {
  let value: string | null = given;
  if (name === "priority" || name === "state") {
    const allowed = { priority: store.PRIORITIES, state: store.STATES }[name];
    if (!allowed.includes(value)) throw new HttpError(422, `${name} cannot be ${value}`);
    if (name === "state" && value === "landing" && i.state !== "landing") throw new HttpError(422, "Only Approve lands an issue.");
  } else if (name === "title") {
    value = words(value);
    if (!value) throw new HttpError(422, "A title cannot be empty.");
  } else if (name === "body") value = value.replace(/\r\n/g, "\n");
  else if (name === "waiting_on") {
    value = words(value) || null;
    if (i.state !== "waiting") throw new HttpError(422, "Only a waiting issue says who it waits on.");
  } else if (name === "due") {
    value = value ? periods.parse(value) : null;
    if (given && (!value || periods.period(value)!.kind !== "day")) throw new HttpError(422, `“${given}” is no day: try 20/05/2027, Nov 8 or Nov 8 20:00.`);
  } else if (name === "parent") {
    value = value || null;
    if (value === i.slug || (value && store.descendants(await store.loadAll(), i.slug).includes(value)))
      throw new HttpError(422, "An issue cannot sit under itself or its own sub-issue.");
    if (value && !(await store.exists(value))) throw new HttpError(422, `No issue ${value}.`);
  } else if (name === "label" || name === "tag") labels.changed(i.labels, labels.changesOf(given)); // key:value sets one, key: takes it away; tag from a page open since before 17 Nov's rename
  else throw new HttpError(422, `No field ${name}.`);
  return value;
}

// Set the field on each issue, all checked before any is saved, so a selection changes whole or not at all. Returns
// the slugs the Workflow automations closed besides them, and the new slug of each that a new title gave one.
async function setFields(slugs: string[], name: string, given: string): Promise<{ closed: string[]; moved?: Record<string, string> }> {
  for (const slug of slugs) {
    await mustExist(slug);
    await checked(await store.load(slug), name, given);
  }
  const closed = new Set<string>(), moved: Record<string, string> = {};
  for (const slug of slugs) {
    const i = await store.load(slug); // as it is now: an earlier one's automations may have closed it
    if (name === "label" || name === "tag") i.labels = labels.changed(i.labels, labels.changesOf(given));
    else (i as unknown as Record<string, string | null>)[name] = await checked(i, name, given);
    for (const other of await store.save(i)) closed.add(other);
    if (i.slug !== slug) moved[slug] = i.slug;
  }
  return { closed: [...closed].filter((s) => !slugs.includes(s)), ...(Object.keys(moved).length ? { moved } : {}) };
}

// --- Works in: your repos, and path completion ---------------------------------------------------------------------

const SKIP = new Set(["node_modules", "vendor", ".venv", "venv", "__pycache__", "dist", "build", ".git"]);
let reposCache: [number, string[]] = [0, []];

const isDir = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

function repos(): string[] {
  if (Date.now() / 1000 - reposCache[0] < 60) return reposCache[1];
  const found: string[] = [], stack: [string, number][] = settings.roots().map((root) => [root, 0]);
  while (stack.length) {
    const [folder, depth] = stack.pop()!;
    let entries: string[];
    try {
      entries = readdirSync(folder).filter((name) => !SKIP.has(name) && !name.startsWith(".") && isDir(join(folder, name))).sort();
    } catch {
      continue;
    }
    for (const name of entries) {
      const entry = join(folder, name);
      if (existsSync(join(entry, ".git"))) found.push(entry);
      else if (depth < 2) stack.push([entry, depth + 1]);
    }
  }
  reposCache = [Date.now() / 1000, found.sort()];
  return reposCache[1];
}

const tilde = (path: string) => (path.startsWith(HOME) ? `~${path.slice(HOME.length)}` : path);

// Folders for the Works in picker: your repos filtered by q, or, when q is a path, its subfolders.
async function folders(q: string): Promise<string[]> {
  if (q.startsWith("~") || q.startsWith("/")) {
    const typed = q === "~" || q.startsWith("~/") ? HOME + q.slice(1) : q;
    let parent: string, partial: string;
    if (typed.endsWith("/")) [parent, partial] = [typed, ""];
    else {
      const at = typed.lastIndexOf("/");
      [parent, partial] = [typed.slice(0, at + 1).replace(/(?<=.)\/+$/, ""), typed.slice(at + 1)];
    }
    let names: string[] = [];
    try {
      names = readdirSync(parent || "/").filter((n) => n.startsWith(partial) && (partial.startsWith(".") || !n.startsWith(".")) && isDir(join(parent || "/", n))).sort();
    } catch {
      names = [];
    }
    return names.slice(0, 30).map((n) => tilde(join(parent, n)));
  }
  // Used: the issues' folders, and the folders chats ran in, such as one picked for a new chat.
  const used = [...[...(await store.loadAll()).values()].map((i) => i.folder), ...chats.agentChats().map((c) => c.cwd)]
    .filter((f): f is string => Boolean(f)).map(tilde);
  const paths = [...new Set([...repos().map(tilde), ...used])].sort();
  const want = q.toLowerCase().split(/\s+/).filter(Boolean);
  return paths.filter((p) => want.every((w) => p.toLowerCase().includes(w))).slice(0, 30);
}

// --- the server ------------------------------------------------------------------------------------------------------

export async function create(): Promise<FastifyInstance> {
  const app = Fastify({ bodyLimit: 32 * 1024 * 1024, forceCloseConnections: "idle", return503OnClosing: false });
  await app.register(formbody);
  app.addHook("preHandler", async (req) => {
    const params = req.params as Record<string, string> | undefined;
    if (params?.slug && store.isId(params.slug)) params.slug = await store.slugOf(params.slug);
  });
  app.addHook("onRequest", (req, _reply, done) =>
    activity.within(req.url.startsWith("/api/host") ? "desk" : fromPage(req) || !req.url.startsWith("/api/") ? "you" : "claude", done));
  await app.register(websocket);

  // A JSON body may be empty, as curl -X POST with no data sends it.
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    if (!String(body).trim()) return done(null, undefined);
    try {
      done(null, JSON.parse(String(body)));
    } catch {
      done(new HttpError(422, "The body is not valid JSON."), undefined);
    }
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, _req, reply) => {
    if (error instanceof HttpError) return reply.code(error.status).send({ detail: error.detail });
    if (error.statusCode && error.statusCode < 500) return reply.code(error.statusCode === 400 ? 422 : error.statusCode).send({ detail: error.message });
    console.error(error);
    return reply.code(500).type("text/plain; charset=utf-8").send("Internal Server Error");
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ detail: "Not Found" }));

  api.routes(app);

  // Changes whenever an issue's file is added, removed or edited.
  app.get("/version", async (_req, reply) => reply.type("text/plain; charset=utf-8").send(pages.version()));

  // desk's pages are the app's: each address answers with it, and the app asks /api/page/... for the data. A team's or
  // a project's old address, from a link in an issue, is the app's too, which lists the issues of its label (routes.tsx).
  for (const path of ["/issues", "/agent/:name", "/teams", "/team/:slug", "/team/:slug/*", "/projects", "/project/:slug", "/project/:slug/*", "/inbox", "/chats", "/search", "/issue/:slug", "/sessions/:id", "/settings", "/settings/:section", "/extensions", "/extensions/:id", "/design", "/todos"])
    app.get(path, async (_req, reply) => web.index(reply));
  app.get("/", async (_req, reply) => reply.redirect("/inbox", 307)); // desk opens on the Inbox
  // The Backlog listed every open issue, and became All issues on 17 Oct; /park was its name before that. The Issues
  // tabs Active and Backlog left on 17 Nov for the one list.
  for (const path of ["/backlog", "/park", "/issues/active", "/issues/backlog"]) {
    app.get(path, async (req, reply) => {
      const query = rawQuery(req);
      return reply.redirect("/issues" + (query ? `?${query}` : ""), 301);
    });
  }
  app.get("/p/*", async (req: Req, reply) => reply.redirect(`/issue/${req.params["*"]}`, 307)); // pages were /p/<slug> before issues were called issues
  // The Agent tab became Sessions on 15 Oct, and Sessions left the sidebar on 17 Oct: the sidebar lists what runs, and
  // the corner's clock finds the rest.
  for (const path of ["/sessions", "/agent"]) app.get(path, async (_req, reply) => reply.redirect("/inbox", 301));
  for (const path of ["/life", "/life/*"]) app.get(path, async (_req, reply) => reply.redirect("/keeper/", 301));
  // The app lived at /app beside the old pages while they were ported (16 Oct); its addresses are desk's own now.
  for (const path of ["/app", "/app/*"]) {
    app.get(path, async (req: Req, reply) => {
      const query = rawQuery(req);
      return reply.redirect(`/${req.params["*"] ?? ""}` + (query ? `?${query}` : ""), 301);
    });
  }
  // Vite names each asset by its content hash, so a browser may keep it for good.
  app.get("/assets/*", async (req: Req, reply) => web.asset(reply, `assets/${req.params["*"]}`, "public, max-age=31536000, immutable"));
  app.get("/fonts/*", async (req: Req, reply) => web.asset(reply, `fonts/${req.params["*"]}`, "no-cache"));
  app.get("/favicon.svg", async (_req, reply) => web.asset(reply, "favicon.svg", "no-cache"));
  // What Chrome on the phone needs to install desk as an app: its manifest and its icons.
  app.get("/manifest.webmanifest", async (_req, reply) => web.asset(reply, "manifest.webmanifest", "no-cache"));
  app.get("/sw.js", async (_req, reply) => web.asset(reply, "sw.js", "no-cache"));
  app.get("/icons/*", async (req: Req, reply) => web.asset(reply, `icons/${req.params["*"]}`, "no-cache"));

  app.get("/api/apps", async () => ({ apps: apps.list() }));
  for (const path of ["/:app", "/:app/*"]) app.get(path, async (req: Req, reply) => apps.page(req, reply));
  await app.register(async (through) => {
    through.removeAllContentTypeParsers();
    through.addContentTypeParser("*", (_req, body, done) => done(null, body));
    through.route({ method: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"], url: "/api/:app/*", handler: (req, reply) => apps.pass(req as Req, reply) });
  });

  // --- the pages' data
  app.get("/api/page/frame", async () => pages.framePage(sync.oldTabs()));
  app.get("/api/page/issue/:slug", async (req: Req) => pages.issuePage(req.params.slug));
  app.get("/api/page/session/:id/changes", async (req: Req) => pages.changesPage(req.params.id, req.query));
  app.post("/api/page/session/:id/reviewed", async (req: Req) => {
    if (!fromPage(req)) throw new HttpError(403, "Only desk’s page ticks a file Reviewed.");
    const b = (req.body ?? {}) as { change?: unknown; path?: unknown; old?: unknown; blob?: unknown; on?: unknown };
    if (typeof b.change !== "string" || typeof b.path !== "string" || !b.path) throw new HttpError(422, "Send the file’s change and path.");
    await changes.tick(req.params.id, b.change, { path: b.path, old: typeof b.old === "string" ? b.old : null, blob: typeof b.blob === "string" ? b.blob : null }, b.on !== false);
    return { ok: true };
  });
  // The user's comments on a session's diff lines (comments.ts): a new thread, its words while pending, Submit review, a
  // reply, resolve. What goes to the session comes back as message, which the page sends into the chat as the user's.
  const page = (req: FastifyRequest, what: string) => { if (!fromPage(req)) throw new HttpError(403, `Only desk’s page ${what}.`); };
  const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, unknown>;
  app.post("/api/page/session/:id/comments", async (req: Req) => { page(req, "comments on a diff"); return comments.start(req.params.id, body(req)); });
  app.post("/api/page/session/:id/review", async (req: Req) => { page(req, "sends a review"); return comments.submit(req.params.id, body(req).body); });
  app.patch("/api/page/comments/:id", async (req: Req) => { page(req, "edits a comment"); return comments.edit(req.params.id, body(req).body); });
  app.delete("/api/page/comments/:id", async (req: Req) => { page(req, "drops a comment"); await comments.drop(req.params.id); return { ok: true }; });
  app.post("/api/page/threads/:id/reply", async (req: Req) => { page(req, "replies on a thread"); return comments.yours(req.params.id, body(req).body); });
  app.post("/api/page/threads/:id/resolve", async (req: Req) => { page(req, "resolves a thread"); return comments.resolve(req.params.id, body(req).on !== false); });
  app.post("/api/page/issues/:slug/comments", async (req: Req) => { page(req, "comments on an issue"); return issuecomments.start(req.params.slug, body(req).body); });
  app.post("/api/page/issue-threads/:id/reply", async (req: Req) => { page(req, "replies on an issue's thread"); return issuecomments.reply(req.params.id, body(req).body); });
  app.post("/api/page/issue-threads/:id/resolve", async (req: Req) => { page(req, "resolves an issue's thread"); return issuecomments.resolve(req.params.id, body(req).on !== false); });
  app.patch("/api/page/issue-comments/:id", async (req: Req) => { page(req, "edits an issue's comment"); return issuecomments.edit(req.params.id, body(req).body); });
  app.delete("/api/page/issue-comments/:id", async (req: Req) => { page(req, "deletes an issue's comment"); await issuecomments.drop(req.params.id); return { ok: true }; });
  app.get("/api/page/session/:id/changes/any", async (req: Req) => pages.anyChangePage(req.params.id));
  app.get("/api/page/session/:id/changes/file", async (req: Req) => pages.changedFilePage(req.params.id, req.query.change ?? "", req.query.blob ?? ""));
  app.get("/api/page/issues", async (req) => pages.issuesPage(rawQuery(req)));
  app.get("/api/page/agent/:name", async (req: Req) => pages.agentPage(req.params.name));
  app.get("/api/page/search/fields", async () => fields.fields());
  app.post("/api/page/search/log", async (req: Req) => { await searchlog.add(req.body ?? {}); return { ok: true }; });
  app.get("/api/page/search/picks", async () => ({ picks: await searchlog.picks() }));
  app.get("/api/page/search/log", async (req: Req) => ({ searches: await searchlog.recent(Number(req.query.days) || 7) }));
  app.post("/api/page/slow-open", async (req: Req) => { page(req, "reports a slow open"); live.slowOpen(body(req)); return { ok: true }; });
  app.get("/api/page/search/chats", async () => ({ chats: await sessions.catalog() }));
  app.get("/api/page/search", async (req: Req) => pages.searchPage(req.query.q ?? "", req.query.kind ?? ""));
  app.get("/api/page/file/:slug/:name", async (req: Req) => pages.filePage(req.params.slug, req.params.name));
  // The Inbox's rows, newest first, for an agent or a script: the app holds them itself (inbox.ts).
  app.get("/api/inbox", async () => pages.inboxRows());
  // The thread as it stands now, for its chat's Claude to read again.
  // A thread a chat follows reads on after desk pruned its notices.
  app.get("/api/threads/:id", async (req: Req, reply: FastifyReply) => {
    const id = req.params.id;
    if (!threads.IS.test(id) || (!(await notices.ofThread(id)).length && !(await chats.follower(id)))) throw new HttpError(404, "No such thread.");
    return reply.type("text/plain; charset=utf-8").send(threads.asText(await threads.whole(id)));
  });
  // A thread the chat follows, attached by its model on the user's word, by the thread's link or desk's id for it, and
  // let go of (chats.ts, follow). The attach answers with the thread whole, for the model to read.
  const threadOf = async (req: Req, attaching: boolean) => {
    const chat = chats.found(req.params.id);
    if (!chat) throw new HttpError(404, "No such chat");
    const { thread } = (req.body ?? {}) as { thread?: unknown };
    try {
      return { id: chat.id, thread: await threads.idOf(String(thread ?? ""), attaching) };
    } catch (error) {
      if (error instanceof threads.Refused) throw new HttpError(422, error.message);
      throw error;
    }
  };
  app.post("/api/chats/:id/threads", async (req: Req) => {
    const { id, thread } = await threadOf(req, true);
    const { chat, from, filed } = await chats.follow(id, thread);
    if (CONNECT && thread.startsWith("jira:")) await jira.follow(thread.slice("jira:".length));
    const moved = from ? ` It left the chat “${from.named || from.title}”, which followed it until now: a thread is one chat’s.` : "";
    const issue = filed ? ` ${chats.filedNote(filed, thread)}.` : "";
    const said = await threads.whole(thread);
    if (said.length) await notices.readUpTo(thread, Math.max(...said.map((s) => s.at)));
    return { thread, follows: chat.threads, says: `This chat follows ${thread} now.${moved}${issue} The thread as it stands, oldest first, is under text.`,
      text: threads.asText(said) };
  });
  app.delete("/api/chats/:id/threads", async (req: Req) => {
    const { id, thread } = await threadOf(req, false);
    try {
      const chat = await chats.letGo(id, thread);
      return { thread, follows: chat.threads ?? [], says: `This chat no longer follows ${thread}: its later messages are dropped.` };
    } catch (error) {
      if (error instanceof chats.NotFollowed) throw new HttpError(404, error.message);
      throw error;
    }
  });
  // The threads in an issue's details, and the switch on each, from desk's page alone (chats.ts, setSubscribed).
  app.get("/api/page/issue-threads", async (req: Req) => {
    const { slug } = req.query as { slug?: string };
    if (!slug || !(await store.exists(slug))) throw new HttpError(404, "No such issue");
    return pages.issueThreads(slug);
  });
  app.put("/api/chats/:id/threads/subscribed", async (req: Req) => {
    const { id, thread } = await threadOf(req, false);
    try {
      const chat = await chats.setSubscribed(id, thread, (req.body as { on?: unknown }).on !== false);
      return { thread, unsubscribed: chat.unsubscribed ?? [] };
    } catch (error) {
      if (error instanceof chats.NotFollowed) throw new HttpError(404, error.message);
      throw error;
    }
  });
  app.register(async (raw) => {
    raw.removeContentTypeParser("application/x-www-form-urlencoded");
    raw.addContentTypeParser("*", { parseAs: "string" }, (_req, body, done) => done(null, body));
    // mailhook's events, a JSON line each, from its subscriber in ~/projects/mailhook/subscribers.toml (github.ts,
    // take). A body is read as text, whatever its content type says.
    raw.post("/api/mailhook", async (req: Req) => {
      let events: (github.Event | jira.Event)[];
      try {
        events = String(req.body ?? "").split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line));
      } catch {
        throw new HttpError(400, "Each line is one of mailhook's events, as JSON.");
      }
      const followed = new Set<string>();
      for (const t of chats.attached()) if (await chats.follower(t)) followed.add(t);
      const isJira = (e: github.Event | jira.Event): e is jira.Event => e.source === "jira";
      const pulls = await github.take(events.filter((e): e is github.Event => !isJira(e)), followed, githubstream.covers);
      return { github: pulls, jira: await jira.take(events.filter(isJira), followed) };
    });
  });
  // The verdict of the chat a thread's new messages woke, as its turn ends (wakes.ts): now, later or noted, with the
  // line its row shows after who wrote where.
  app.post("/api/wakes/:id", async (req: Req) => {
    const { verdict, why } = (req.body ?? {}) as { verdict?: unknown; why?: unknown };
    if (typeof verdict !== "string" || !wakes.VERDICTS.has(verdict)) throw new HttpError(400, "verdict is now, later or noted.");
    try {
      const w = await wakes.answer(req.params.id, verdict as wakes.Verdict, typeof why === "string" ? why : "");
      const row = { now: "the issue's row comes up unread and pops up", later: "the issue's row comes up unread, with no pop-up", noted: "the issue's row stays as it was" }[w.verdict!];
      return { wake: w.id, verdict: w.verdict, why: w.why, says: `${row}. Leave the issue's state as it is.` };
    } catch (e) {
      if (e instanceof wakes.NoWake) throw new HttpError(404, e.message);
      throw e;
    }
  });
  // The wakes of the last days and what they cost, summed by day, by chat and by verdict (wakes.ts, report).
  app.get("/api/wakes", async (req: Req) => {
    const days = Number((req.query as { days?: string }).days ?? 7);
    if (!Number.isFinite(days) || days <= 0) throw new HttpError(400, "days is a number of days back, such as 7.");
    return wakes.report(Math.min(days, wakes.DAYS));
  });
  // A made-up notice, on a test desk alone, which connects to nothing (config.ts, CONNECT): a test of
  // the Inbox's rows and pop-ups writes its own. 8790's come only from its connectors.
  app.post("/api/notices", async (req: Req) => {
    if (!TEST) throw new HttpError(403, "Only a test desk takes made-up notices.");
    const b = (req.body ?? {}) as Record<string, unknown>;
    const text = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : "");
    const source = b.source === "github" || b.source === "slack" ? b.source : "jira";
    const id = text("id") || `${source}:test:${Date.now()}`;
    const verdict = ["now", "later", "dropped"].includes(text("verdict")) ? (text("verdict") as notices.Verdict) : null;
    const n = { id, source, thread: text("thread") || id, place: text("place") || { jira: "IGH-333", github: "qikify/genai-api#1", slack: "#general" }[source], who: text("who") || "someone",
      text: text("text"), link: text("link"), at: typeof b.at === "number" ? b.at : Date.now() / 1000, verdict, why: text("why"), mine: b.mine === true } as const;
    return { added: await notices.add(n) };
  });
  // The Inbox's ⋯ menu, U and Backspace (Linear's): rows read, or unread again, or deleted, by their ids; with none,
  // every row, and with read, only the rows already read, as Linear's Delete all read. The app hears it as any write.
  app.post("/api/inbox/read", async (req: Req) => {
    if (!fromPage(req)) throw new HttpError(403, "Only desk’s page changes the Inbox.");
    const { keys, unread } = (req.body ?? {}) as unknown as { keys?: string[]; unread?: boolean };
    return { changed: await pages.markRows(unread ? "unread" : "read", Array.isArray(keys) ? keys : null) };
  });
  app.post("/api/inbox/delete", async (req: Req) => {
    if (!fromPage(req)) throw new HttpError(403, "Only desk’s page changes the Inbox.");
    const { keys, read } = (req.body ?? {}) as unknown as { keys?: string[]; read?: boolean };
    return { changed: await pages.markRows("delete", Array.isArray(keys) ? keys : null, read === true) };
  });

  app.get("/api/push/key", async () => ({ key: (await push.vapid()).publicKey }));
  app.post("/api/push/subscribe", async (req: Req) => {
    if (!fromPage(req)) throw new HttpError(403, "Only desk’s page subscribes a browser.");
    const { endpoint, keys } = (req.body ?? {}) as unknown as Partial<push.Subscription>;
    if (typeof endpoint !== "string" || !endpoint.startsWith("https://") || typeof keys?.p256dh !== "string" || typeof keys.auth !== "string")
      throw new HttpError(422, "Send the browser’s PushSubscription.");
    await push.subscribe({ endpoint, keys }, req.headers["user-agent"] ?? "");
    return { ok: true };
  });
  app.post("/api/push/unsubscribe", async (req: Req) => {
    if (!fromPage(req)) throw new HttpError(403, "Only desk’s page unsubscribes a browser.");
    const { endpoint } = (req.body ?? {}) as unknown as { endpoint?: unknown };
    if (typeof endpoint !== "string" || !endpoint) throw new HttpError(422, "Send the subscription’s endpoint.");
    await push.unsubscribe(endpoint);
    return { ok: true };
  });

  app.get("/issue/:slug/f/:name", async (req: Req, reply) => {
    const path = pages.issueFile(req.params.slug, req.params.name);
    if (!path) throw new HttpError(404, "Not Found");
    const asIs = "raw" in req.query || req.headers["sec-fetch-dest"] === "image";
    const drawn = !asIs && ([".md", ".d2"].includes(extname(path)) || customeditors.editorFor(basename(path)));
    return drawn ? web.index(reply) : web.sendFile(reply, path);
  });

  app.get("/api/editors/:slug/:name", async (req: Req, reply) => {
    const path = pages.issueFile(req.params.slug, req.params.name);
    const editor = path ? await customeditors.open(path) : null;
    if (!editor) throw new HttpError(404, "Not Found");
    reply.header("cache-control", "no-store").header("x-frame-options", "SAMEORIGIN");
    if (!editor.scripts) reply.header("content-security-policy", "script-src 'none'");
    return reply.type("text/html; charset=utf-8").send(editor.html);
  });
  app.get("/api/webviews/:id", {
    websocket: true,
    preValidation: async (req, reply) => {
      if (!fromDesk(req)) await reply.code(403).send();
    },
  }, (socket, req) => customeditors.connect(socket, (req.params as { id: string }).id));

  // A screenshot of the issue's screens/ folder, before or after a UI change.
  app.get("/issue/:slug/screens/:name", async (req: Req, reply) => {
    const path = pages.issueScreen(req.params.slug, req.params.name);
    if (!path) throw new HttpError(404, "Not Found");
    return web.sendFile(reply, path);
  });

  // A desktop notification was clicked: bring forward the browser window showing the tab, found by its title.
  app.post("/raise", async (req: Req) => {
    const title = field(req, "title", null);
    let raised;
    try {
      raised = await window.raiseTitled(title);
    } catch (error) {
      throw new HttpError(503, (error as Error).message);
    }
    if (!raised) throw new HttpError(404, `No window shows ${title}.`);
    return { ok: true };
  });

  // --- an issue's fields: one, or the same one on every issue of a list's selection (slugs, field and value as JSON).
  // Each answers with the issues the Workflow automations closed besides them, for the page to say so.
  app.post("/issue/:slug/set", async (req: Req) => {
    const name = field(req, "field", null), base = req.body?.base;
    let value = field(req, "value");
    // An edit to the issue's document on its page, which sends the document it started from: a section it left as it
    // was keeps what a session wrote there meanwhile.
    if (name === "body" && typeof base === "string") {
      await mustExist(req.params.slug);
      value = store.merged((await store.load(req.params.slug)).body, value, base);
    }
    return setFields([req.params.slug], name, value);
  });

  app.post("/issues/set", async (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const slugs = Array.isArray(body.slugs) ? body.slugs.filter((s): s is string => typeof s === "string") : [];
    if (!slugs.length) throw new HttpError(422, "slugs is required");
    if (typeof body.field !== "string") throw new HttpError(422, "field is required");
    return setFields(slugs, body.field, typeof body.value === "string" ? body.value : "");
  });

  // Marks the issue and its sub-issues deleted (issues.ts, trash); POST /trash/<slug>/restore undoes it.
  app.post("/issue/:slug/delete", async (req: Req) => {
    await mustExist(req.params.slug);
    const parent = (await store.load(req.params.slug)).parent;
    return { deleted: await store.trash(req.params.slug), parent };
  });

  app.post("/trash/:slug/restore", async (req: Req) => {
    try {
      return { restored: await store.restore(req.params.slug) };
    } catch (error) {
      if (error instanceof store.Missing) throw new HttpError(404, "Nothing to restore.");
      throw error;
    }
  });

  // Open issues an issue can move under: not itself, nor any of its sub-issues.
  app.get("/api/parents", async (req: Req) => {
    const exclude = req.query.exclude ?? "";
    const all = await store.loadAll();
    const skip = new Set(exclude ? [exclude, ...store.descendants(all, exclude)] : []);
    return [...all.values()].filter((i) => !CLOSED.has(i.state) && !skip.has(i.slug)).sort(byRank).map((i) => ({ slug: i.slug, title: i.title, state: i.state }));
  });

  app.post("/issue/:slug/folder", async (req: Req, reply) => {
    const i = await store.load(req.params.slug);
    i.folder = field(req, "folder").trim() || null;
    await store.save(i);
    return back(reply, i.slug);
  });

  app.get("/api/folders", async (req: Req) => folders(req.query.q ?? ""));

  // --- the issue's one session

  // Start: a chat starts on the issue, in its folder. Pressed on
  // desk's page in a folder Claude Code does not trust yet, desk trusts it and starts again, so one press does it.
  app.post("/issue/:slug/start", async (req: Req, reply) => {
    const slug = req.params.slug, i = await store.load(slug);
    if (chats.sessionOfIssue(slug)) return back(reply, slug);
    try {
      try {
        await agents.start(i);
      } catch (error) {
        if (!(error instanceof agents.TrustError) || !fromPage(req)) throw error;
        try {
          agents.trust(agents.workdir(i));
        } catch (failed) {
          return back(reply, slug, (failed as Error).message, true);
        }
        await agents.start(i);
      }
    } catch (error) {
      return back(reply, slug, (error as Error).message, error instanceof agents.TrustError);
    }
    i.state = "running";
    await store.save(i);
    return back(reply, slug);
  });

  // Trust the issue's folder in Claude Code. Only desk's own page may ask, so the agent's curl cannot trust a folder.
  app.post("/issue/:slug/trust", async (req: Req, reply) => {
    if (!fromPage(req)) throw new HttpError(403, "Trust a folder from its issue page in desk.");
    const i = await store.load(req.params.slug);
    try {
      agents.trust(agents.workdir(i));
    } catch (error) {
      return back(reply, i.slug, (error as Error).message);
    }
    return back(reply, i.slug, `Trusted ${agents.workdir(i)}. Press Start again.`);
  });

  // Approve, the gate, which shows once the issue's session said how the work lands (land.ts,
  // approvable): desk runs those steps itself, the ones you left ticked, with no turn of the
  // session's: "approve means just mark the issue done instead of another round of agent" (the user, 22 Oct). A step
  // that fails goes to the session, with its output. With nothing to land it is done at once. Either way, an issue with a sub-issue still open waits on it
  // instead of Done (issues.ts, landedState). From the Inbox you stay in the Inbox.
  app.post("/issue/:slug/approve", async (req: Req, reply) => {
    const slug = req.params.slug, i = await store.load(slug);
    const fromInbox = field(req, "src") === "inbox";
    const before = fromInbox ? (await pages.notifications(await store.loadAll(), slug)).map((n) => n.slug) : []; // with the one open
    const stay = (message: string | null = null, trust = false) => back(reply, slug, message, trust, fromInbox);
    const leave = (message: string) => (i.state === "running" ? stay(message) : fromInbox ? onward(reply, before, slug, message) : back(reply, slug));
    if (!land.approvable(i)) return stay("Approve waits until the session said how the work lands.");
    const lands = land.landsOf(i)!;
    // A test desk runs no landing step and wakes no session to land it: either would land the work in the user's real
    // repos. The issue moves as Approve would move it, so the button can be tested.
    if (TEST) {
      await store.move(i, { ...(await land.leaves(i, lands)), landed: "nothing ran, on a test desk" });
      return leave(`Approved on a test desk: ${i.title}`);
    }
    let message = `Approved: ${i.title}`;
    // The steps you unticked, by their place: "1,3".
    const skip = new Set(field(req, "skip").split(",").filter(Boolean).map(Number));
    if (!(await store.move(i, { state: "landing", landing: store.now() }))) return stay("Someone else moved the issue meanwhile.");
    const { ran, ok, restart } = await land.runSteps(i, lands.steps, skip);
    if (ok) {
      const last = ran.slice(0, lands.steps.length).filter((r) => !r.skipped).at(-1);
      const landed = lands.landed || last?.output.split("\n").at(-1) || (last ? "steps ran" : "nothing to land");
      const pr = landed.match(api.PULL);
      await store.move(i, { ...(await land.leaves(i, lands)), landed, ...(pr && !i.link && { link: pr[0] }) });
      message = `Landed: ${i.title}` + restart();
    } else if (chats.sessionOfIssue(slug)) {
      try {
        await agents.landFailed(i, land.told(ran));
        message = `A step failed, and its output went to the session: ${i.title}` + restart();
      } catch (error) {
        await store.move(i, { state: "running" });
        return stay(`A step failed, and ${(error as Error).message}` + restart());
      }
    } else {
      await store.move(i, { state: "running" });
      return stay(`A step failed: ${ran.find((r) => r.code)?.step}` + restart());
    }
    return leave(message);
  });

  // --- sessions: the corner's history, and New session
  // New session: a new chat, opened in the panel, whose session starts with its first message.
  app.post("/sessions/new", async () => ({ id: (await chats.newChat()).session }));

  // --- the session panel (live.ts): its socket, and what it sends.
  const sessionOf = (req: Req) => {
    if (!live.SESSION_ID.test(req.params.id)) throw new HttpError(404, "No such session.");
    return req.params.id;
  };
  const mustBePage = (req: Req) => {
    if (!fromPage(req)) throw new HttpError(403, "Only desk's page writes into a session.");
  };
  app.get("/api/live/:id", {
    websocket: true,
    preValidation: async (req, reply) => {
      const { id } = req.params as { id: string };
      if (!live.SESSION_ID.test(id) || !(fromDesk(req) || fromClient(req, chats.agentChatOf(id)?.agent))) await reply.code(403).send();
    },
  }, (socket, req) => void live.connect(socket, (req.params as { id: string }).id));
  app.post("/api/live/:id/send", async (req: Req) => {
    mustBePage(req);
    const body = (req.body ?? {}) as unknown as live.Sent;
    if (!body.text?.trim() && !body.images?.length && !body.files?.length) throw new HttpError(422, "Nothing to send.");
    try {
      await live.send(sessionOf(req), body);
      return { ok: true };
    } catch (error) {
      throw new HttpError(409, (error as Error).message);
    }
  });
  app.post("/api/live/:id/edit", async (req: Req) => {
    mustBePage(req);
    const { key, text, uuid } = (req.body ?? {}) as unknown as Partial<live.Edit>;
    if (!key || typeof text !== "string" || !uuid) throw new HttpError(422, "Which message, and what should it say?");
    try {
      await live.edit(sessionOf(req), { key, text, uuid });
      return { ok: true };
    } catch (error) {
      throw new HttpError(409, (error as Error).message);
    }
  });
  app.post("/api/live/:id/withdraw", async (req: Req) => {
    mustBePage(req);
    const { uuid } = (req.body ?? {}) as unknown as { uuid?: string };
    if (!uuid) throw new HttpError(422, "Which message?");
    try {
      return { withdrawn: await live.withdraw(sessionOf(req), uuid) };
    } catch (error) {
      throw new HttpError(409, (error as Error).message);
    }
  });
  app.post("/api/live/:id/interrupt", async (req: Req) => {
    if (!fromClient(req, chats.agentChatOf(req.params.id)?.agent)) mustBePage(req);
    try {
      await live.interrupt(sessionOf(req));
    } catch (error) {
      throw new HttpError(409, (error as Error).message);
    }
    return { ok: true };
  });
  app.post("/api/agents/:id/chat", async (req: Req) => {
    const agent = roster.find(req.params.id);
    if (!agent || !fromClient(req, agent.name)) throw new HttpError(403, "Only the program that keeps this agent's chats writes in one.");
    const { text, session } = (req.body ?? {}) as { text?: unknown; session?: unknown };
    if (typeof text !== "string" || !text.trim()) throw new HttpError(422, "Nothing to send.");
    const chat = typeof session === "string" ? chats.agentChatOf(session) : null;
    try {
      if (chat?.agent !== agent.name || chat.deleted) return { session: (await chats.agentChat(agent, text)).session };
      await live.send(chat.session, { text });
      return { session: chat.session };
    } catch (error) {
      throw new HttpError(409, (error as Error).message);
    }
  });
  // A new chat's folder, picked in its composer before its first message: its session starts there. Gives the chat's
  // head and chips what they show now.
  app.post("/api/live/:id/folder", async (req: Req) => {
    mustBePage(req);
    const body = (req.body ?? {}) as { folder?: unknown }, typed = String(body.folder ?? "").trim();
    const path = resolve(typed === "~" || typed.startsWith("~/") ? HOME + typed.slice(1) : typed);
    if (!typed || !isDir(path)) throw new HttpError(422, `No folder ${typed}.`);
    const chat = chats.agentChatOf(sessionOf(req));
    if (!chat || !chats.empty(chat)) throw new HttpError(409, "Only a new chat's folder is picked, before its first message.");
    await chats.startIn(chat, path);
    return live.meta(chat.session);
  });
  app.post("/api/live/:id/model", async (req: Req) => {
    mustBePage(req);
    const { model, effort } = (req.body ?? {}) as unknown as models.Pick;
    try {
      return { ok: true, effort: await models.change(sessionOf(req), { ...(model ? { model } : {}), ...(effort ? { effort } : {}) }) };
    } catch (error) {
      throw new HttpError(422, (error as Error).message);
    }
  });
  // A chat's own title, typed in its head or in the sidebar's menu; an empty one gives it back Claude Code's.
  app.post("/api/live/:id/title", async (req: Req) => {
    mustBePage(req);
    const { title } = (req.body ?? {}) as unknown as { title?: string };
    try {
      await chats.rename(sessionOf(req), String(title ?? "").replace(/\s+/g, " ").trim().slice(0, 200));
    } catch (error) {
      if (!(error instanceof chats.NoChat)) throw error;
      throw new HttpError(404, error.message);
    }
    return { ok: true }; // the write tells the apps, and the frame with it
  });
  // A sidebar row's Delete, out of sight with its files kept, and its toast's Undo (deleted false).
  app.post("/api/live/:id/delete", async (req: Req) => {
    mustBePage(req);
    const { deleted, dropped } = (req.body ?? {}) as unknown as { deleted?: boolean; dropped?: string };
    let answer: { dropped?: string };
    try {
      answer = await chats.remove(sessionOf(req), deleted !== false, typeof dropped === "string" ? dropped : undefined);
    } catch (error) {
      if (error instanceof chats.NoChat) throw new HttpError(404, error.message);
      if (error instanceof chats.AtWork) throw new HttpError(409, error.message);
      throw error;
    }
    return { ok: true, ...answer };
  });
  // A sidebar row's Pin and Unpin: the session goes up into Pinned, or back to Chats.
  app.post("/api/live/:id/pin", async (req: Req) => {
    mustBePage(req);
    const { pinned } = (req.body ?? {}) as unknown as { pinned?: boolean };
    await pins.set(sessionOf(req), pinned !== false);
    sync.frameChanged();
    return { ok: true };
  });
  app.get("/api/models", async () => {
    try {
      return await models.menu();
    } catch (error) {
      throw new HttpError(502, `Claude Code did not list its models: ${(error as Error).message}`);
    }
  });
  // The extensions (extensions.ts): each as its page draws it, switched on or off there and its settings set there; and
  // a command the app runs, which answers with its first step, then with the next each time the app answers a quick
  // pick it opened.
  const mustBeDesk = (req: Req) => {
    if (!fromPage(req)) throw new HttpError(403, "Only desk's page changes an extension or runs its commands.");
  };
  app.get("/api/extensions", async () => extensions.list());
  app.get("/api/extensions/:name", async (req: Req) => extensions.one(req.params.name));
  app.get("/api/extensions/:name/tools", async (req: Req) => extensions.tools(req.params.name));
  app.put("/api/extensions/:name", async (req: Req) => {
    mustBeDesk(req);
    const { on } = (req.body ?? {}) as unknown as { on?: boolean };
    if (typeof on !== "boolean") throw new HttpError(422, "Send whether desk runs it, as {\"on\": true}.");
    return extensions.turn(req.params.name, on);
  });
  app.patch("/api/extensions/:name/settings", async (req: Req) => {
    mustBeDesk(req);
    const body = req.body as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(422, "Send the settings by name, as {\"pool.floor\": \"3G\"}; null puts one back to its default.");
    return extensions.configure(req.params.name, body as Record<string, unknown>);
  });
  const askPage = async (req: Req, reply: FastifyReply) => {
    if (req.method !== "GET") mustBeDesk(req);
    const said = await extensions.askPage(req.params.id, { method: req.method, path: req.params["*"], query: new URL(req.url, "http://desk").search.slice(1), body: req.body });
    return reply.code(said.status).send(said.body);
  };
  app.get("/api/pages/:id/*", askPage);
  app.post("/api/pages/:id/*", askPage);
  app.get("/api/registry", async (req: Req) => registry.search(req.query.q ?? ""));
  app.get("/api/registry/server", async (req: Req) => registry.one(req.query.name ?? ""));
  app.post("/api/registry/install", async (req: Req) => {
    mustBeDesk(req);
    const { name } = (req.body ?? {}) as unknown as { name?: unknown };
    if (typeof name !== "string" || !name) throw new HttpError(422, "Send the server's name in its registry, as {\"name\": \"io.draw/mcp\"}.");
    return registry.install(name);
  });
  app.get("/api/claude/servers", async () => registry.claudes());
  app.get("/api/claude/servers/:name/tools", async (req: Req) => registry.toolsOf(req.params.name));
  app.post("/api/claude/servers/:name/login", async (req: Req) => {
    mustBeDesk(req);
    return registry.signIn(req.params.name);
  });
  app.get("/api/claude/servers/:name/login", async (req: Req) => registry.signedIn(req.params.name));
  app.delete("/api/claude/servers/:name/login", async (req: Req) => {
    mustBeDesk(req);
    return registry.signOut(req.params.name);
  });
  app.delete("/api/claude/servers/:name", async (req: Req) => {
    mustBeDesk(req);
    return registry.uninstall(req.params.name);
  });
  app.post("/api/commands/:id", async (req: Req) => {
    mustBeDesk(req);
    const { args } = (req.body ?? {}) as unknown as { args?: unknown[] };
    return extensions.run(req.params.id, Array.isArray(args) ? args : []);
  });
  app.post("/api/commands/asks/:id", async (req: Req) => {
    mustBeDesk(req);
    const { pick } = (req.body ?? {}) as unknown as { pick?: number | null };
    if (pick !== null && !Number.isInteger(pick)) throw new HttpError(422, "Send the item picked, by its place in the list, or null.");
    return extensions.answer(req.params.id, pick ?? null);
  });
  // Ends the process of a session desk's host holds, for the bar's Sessions list, from desk's page alone: its next message
  // starts it again.
  app.post("/api/sessions/:id/close", async (req: Req) => {
    mustBePage(req);
    if (!(await hosted.holds(req.params.id))) throw new HttpError(404, "desk's host holds no such session.");
    await hosted.close(req.params.id);
    return { ok: true };
  });
  app.post("/api/live/:id/run", async (req: Req) => {
    if (!fromThisLaptop(req)) throw new HttpError(403, "Only desk's page on this laptop runs a command here.");
    const session = sessionOf(req), { command, shell = "bash" } = (req.body ?? {}) as { command?: unknown; shell?: unknown };
    if (typeof command !== "string" || !command.trim()) throw new HttpError(422, "Send the command to run.");
    if (typeof shell !== "string" || !runner.SHELLS.includes(shell)) throw new HttpError(422, `Only ${runner.SHELLS.join(" and ")} blocks run here.`);
    if (command.length > 100_000) throw new HttpError(422, "That command is too long.");
    const m = await live.meta(session);
    if (!m.chat) throw new HttpError(404, "No such chat.");
    const folder = m.cwd && isDir(m.cwd) ? m.cwd : HOME;
    try {
      return { ok: true, ...(await runner.open(session, command, folder, m.title, shell)) };
    } catch (error) {
      if (error instanceof runner.RunError) throw new HttpError(502, error.message);
      throw error;
    }
  });
  const answering = async (act: () => void) => {
    try {
      act();
    } catch (error) {
      if (error instanceof sudo.SudoError) throw new HttpError(error.status, error.message);
      throw error;
    }
    return { ok: true };
  };
  app.post("/api/live/:id/sudo/:ask", async (req: FastifyRequest<{ Params: { id: string; ask: string } }>) => {
    if (!fromThisLaptop(req)) throw new HttpError(403, "Only desk's page on this laptop takes the password.");
    const { password } = (req.body ?? {}) as { password?: unknown };
    return answering(() => sudo.enter(req.params.id, req.params.ask, typeof password === "string" ? password : ""));
  });
  app.delete("/api/live/:id/sudo/:ask", async (req: FastifyRequest<{ Params: { id: string; ask: string } }>) => {
    if (!fromPage(req)) throw new HttpError(403, "Only desk's page refuses a command.");
    return answering(() => sudo.refuse(req.params.id, req.params.ask));
  });
  app.get("/api/sessions/:id/window", async (req: Req) => {
    if (!namesThisMachine(req)) throw new HttpError(403, "Only this machine reads its windows.");
    const read = await runner.read(sessionOf(req));
    if (!read) throw new HttpError(404, "This chat has no kitty window open: the user has run no block from it, or closed the window.");
    return read;
  });
  app.get("/api/programs", async (req: Req) => {
    if (!namesThisMachine(req)) throw new HttpError(403, "Only this machine lists its programs.");
    return runner.programs();
  });
  app.get("/api/live/:id/files", async (req: Req) => live.files(sessionOf(req), req.query.q ?? ""));
  app.get("/api/live/:id/entries", async (req: Req) => live.entries(sessionOf(req), req.query.q ?? ""));
  app.get("/api/live/:id/commands", async (req: Req) => live.commands(sessionOf(req)));
  // What one of the session's subagents did, by the Agent call that started it: its steps, for that step's fold.
  app.get("/api/live/:id/agent/:tool", async (req: Req) => transcript.subagentItems(sessionOf(req), String(req.params.tool ?? "")));
  // A command's output whole, which the chat holds only the end of (transcript.ts, ending), for its "… 412 more lines".
  app.get("/api/live/:id/result/:tool", async (req: Req) => {
    const text = transcript.resultOf(sessionOf(req), String(req.params.tool ?? ""));
    if (text === null) throw new HttpError(404, "No such result in the chat's transcript.");
    return { text };
  });
  app.get("/api/live/:id/image/:uuid/:n", async (req: Req, reply) => {
    const img = transcript.imageOf(sessionOf(req), String(req.params.uuid ?? ""), Number(req.params.n));
    if (!img) throw new HttpError(404, "No such image in the chat's transcript.");
    return reply.header("cache-control", "private, max-age=86400").type(img.media_type).send(Buffer.from(img.data, "base64"));
  });
  app.get("/api/live/:id/shot/:tool/:n", async (req: Req, reply) => {
    const img = transcript.shotOf(sessionOf(req), String(req.params.tool ?? ""), Number(req.params.n));
    if (!img) throw new HttpError(404, "No such image in the chat's transcript.");
    return reply.header("cache-control", "private, max-age=86400").type(img.media_type).send(Buffer.from(img.data, "base64"));
  });
  // A local image a reply names, as the chat draws it under the words naming it (markdown.ts): only a path the chat's
  // replies name, as written there (~/ for the home folder), and only an image.
  app.get("/api/live/:id/file", async (req: Req, reply) => {
    const named = String((req.query as { path?: string }).path ?? "");
    const type = transcript.IMAGE_TYPES[extname(named).slice(1).toLowerCase()];
    if (!type || !/^(?:\/|~\/)/.test(named)) throw new HttpError(404, "Not a local image path.");
    if (!transcript.names(sessionOf(req), named)) throw new HttpError(404, "No reply of this chat names that path.");
    const file = named.startsWith("~/") ? join(HOME, named.slice(2)) : named;
    if (!existsSync(file) || !statSync(file).isFile()) throw new HttpError(404, "No such file.");
    return reply.header("cache-control", "no-cache").type(type).send(readFileSync(file));
  });
  app.get("/api/live/:id/teammates", async (req: Req) => teammates.list(sessionOf(req)));
  app.get("/api/live/:id/tasks", async (req: Req) => teammates.tasks(sessionOf(req)));

  // --- the app's live sync; a WebSocket is not bound by CORS, so another site could otherwise read every issue
  app.get("/api/sync", {
    websocket: true,
    preValidation: async (req, reply) => {
      if (!fromDesk(req)) await reply.code(403).send();
    },
  }, (socket, req) => void sync.connect(socket, req.query as Record<string, string | undefined>));

  app.get("/api/voice", {
    websocket: true,
    preValidation: async (req, reply) => {
      if (!fromDesk(req)) await reply.code(403).send();
    },
  }, (socket) => voice.connect(socket));

  // --- the session host (host.ts), which tells desk here what each session does (turns.ts)
  app.get("/api/host", {
    websocket: true,
    preValidation: async (req, reply) => {
      if (!fromDesk(req)) await reply.code(403).send();
    },
  }, (socket) => turns.connect(socket));

  return app;
}

