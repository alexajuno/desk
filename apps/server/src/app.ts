// desk's server: every address desk answers (ported from desk/app.py and its routers). The pages are the app's (apps/web), which
// asks /api/page/... for their data (pages.ts); the forms the pages post answer with a redirect that may carry ?msg=
// for the issue's page; the agents' JSON API is api.ts; the app's live sync is sync.ts.
import { existsSync, readdirSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import formbody from "@fastify/formbody";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import * as agents from "./agents.ts";
import * as api from "./api.ts";
import * as chats from "./chats.ts";
import { HOME, TEST } from "./config.ts";
import * as fields from "./fields.ts";
import * as github from "./github.ts";
import * as store from "./issues.ts";
import { byRank, CLOSED } from "./issues.ts";
import * as land from "./land.ts";
import * as live from "./live.ts";
import * as models from "./models.ts";
import * as pick from "./pick.ts";
import * as pages from "./pages.ts";
import * as periods from "./periods.ts";
import * as pins from "./pins.ts";
import * as reviews from "./reviews.ts";
import * as seat from "./seat.ts";
import * as hosted from "./hosted.ts";
import * as poolstatus from "./poolstatus.ts";
import * as projects from "./projects.ts";
import { HttpError } from "./pages.ts";
import * as searchlog from "./searchlog.ts";
import * as sessions from "./sessions.ts";
import * as logins from "./logins.ts";
import * as notices from "./notices.ts";
import * as sync from "./sync.ts";
import * as replies from "./replies.ts";
import * as threads from "./threads.ts";
import { tailnetName } from "./tailnet.ts";
import * as teams from "./teams.ts";
import * as terminal from "./terminal.ts";
import * as transcript from "./transcript.ts";
import * as updates from "./updates.ts";
import * as turns from "./turns.ts";
import * as wakes from "./wakes.ts";
import * as web from "./web.ts";
import * as window from "./window.ts";

type Req = FastifyRequest<{ Params: Record<string, string>; Querystring: Record<string, string>; Body: Record<string, string> | undefined }>;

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
const fail = (detail: string): never => {
  throw new HttpError(422, detail);
};

// A team page's address under a slug the team had before a rename (teams.rename), as its new one: a link in an issue
// or a bookmark goes on to the team, as Linear's old identifiers do. Null for any other address.
async function teamMoved(url: string): Promise<string | null> {
  const [, slug, rest] = url.match(/^\/team\/([\w-]+)(.*)$/) ?? [];
  if (!slug || (await teams.exists(slug))) return null;
  const now = await teams.resolve(slug);
  return now && `/team/${now}${rest}`;
}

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
  } else if (name === "team") {
    value = value ? await teams.resolve(value) ?? fail(`No team ${value}.`) : null;
  } else if (name === "project") {
    value = value || null;
    if (value && !(await projects.exists(value))) throw new HttpError(422, `No project ${value}.`);
  } else if (name === "due") {
    value = value ? periods.parse(value) : null;
    if (given && (!value || periods.period(value)!.kind !== "day")) throw new HttpError(422, `“${given}” is no day: try 20/05/2027 or Nov 8.`);
  } else if (name === "milestone") {
    value = value || null;
    const m = value ? await projects.milestone(value) : null;
    if (value && (!m || m.project !== i.project)) throw new HttpError(422, "That milestone is not one of the issue's project's.");
  } else if (name === "parent") {
    value = value || null;
    if (value === i.slug || (value && store.descendants(await store.loadAll(), i.slug).includes(value)))
      throw new HttpError(422, "An issue cannot sit under itself or its own sub-issue.");
    if (value && !(await store.exists(value))) throw new HttpError(422, `No issue ${value}.`);
  } else throw new HttpError(422, `No field ${name}.`);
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
    (i as unknown as Record<string, string | null>)[name] = await checked(i, name, given);
    // An issue with no team takes its project's, as a Linear issue is in one of its project's teams.
    if (name === "project" && i.project && !i.team) i.team = (await projects.load(i.project)).team;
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

// Git repos under ~/projects, three levels deep, cached for a minute.
function repos(): string[] {
  if (Date.now() / 1000 - reposCache[0] < 60) return reposCache[1];
  const found: string[] = [], stack: [string, number][] = [[join(HOME, "projects"), 0]];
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
  const app = Fastify({ bodyLimit: 32 * 1024 * 1024, forceCloseConnections: true });
  await app.register(formbody);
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
  github.routes(app);

  // Changes whenever an issue's file is added, removed or edited.
  app.get("/version", async (_req, reply) => reply.type("text/plain; charset=utf-8").send(pages.version()));

  // desk's pages are the app's: each address answers with it, and the app asks /api/page/... for the data.
  for (const path of ["/issues", "/issues/:tab", "/agent/:name", "/teams", "/team/:slug", "/team/:slug/all", "/team/:slug/active", "/team/:slug/backlog", "/team/:slug/projects", "/projects", "/project/:slug/issues", "/project/:slug/activity", "/inbox", "/search", "/issue/:slug", "/sessions/:id", "/settings", "/settings/:section"])
    app.get(path, async (req, reply) => {
      const moved = await teamMoved(req.url);
      return moved ? reply.redirect(moved, 302) : web.index(reply);
    });
  app.get("/", async (_req, reply) => reply.redirect("/inbox", 307)); // desk opens on the Inbox
  // A team's Issues is Linear's /team/<slug>/all now, with its Active and Backlog beside it.
  app.get("/team/:slug/issues", async (req: Req, reply) => reply.redirect(`/team/${req.params.slug}/all`, 301));
  // A project's page; until 20 Oct /project/<slug> was a team's, whose links in issues and chats go on to it.
  app.get("/project/:slug", async (req: Req, reply) => {
    const slug = req.params.slug;
    if (!(await projects.exists(slug)) && (await teams.exists(slug))) return reply.redirect(`/team/${slug}`, 301);
    return web.index(reply);
  });
  // The Backlog listed every open issue, and became All issues on 17 Oct; /park was its name before that.
  for (const path of ["/backlog", "/park"]) {
    app.get(path, async (req, reply) => {
      const query = rawQuery(req);
      return reply.redirect("/issues" + (query ? `?${query}` : ""), 301);
    });
  }
  app.get("/p/*", async (req: Req, reply) => reply.redirect(`/issue/${req.params["*"]}`, 307)); // pages were /p/<slug> before issues were called issues
  // The Agent tab became Sessions on 15 Oct, and Sessions left the sidebar on 17 Oct: the sidebar lists what runs, and
  // the corner's clock finds the rest.
  for (const path of ["/sessions", "/agent"]) app.get(path, async (_req, reply) => reply.redirect("/inbox", 301));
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
  app.get("/icons/*", async (req: Req, reply) => web.asset(reply, `icons/${req.params["*"]}`, "no-cache"));

  // --- the pages' data
  app.get("/api/page/frame", async () => pages.framePage(sync.oldTabs()));
  app.get("/api/page/issue/:slug", async (req: Req) => pages.issuePage(req.params.slug));
  app.get("/api/page/issue/:slug/changes", async (req: Req) => pages.changesPage(req.params.slug, req.query.since ?? ""));
  // What the user read of an issue's Changes, as Linear's Diff view keeps it (reviews.ts): a file ticked Reviewed or
  // unticked, by its blob, and the newest commit Changes showed. Only desk's page reads a diff.
  app.post("/api/page/issue/:slug/reviewed", async (req: Req) => {
    if (!fromPage(req)) throw new HttpError(403, "Only desk’s page ticks a file Reviewed.");
    const b = (req.body ?? {}) as { path?: unknown; blob?: unknown; on?: unknown };
    if (typeof b.path !== "string" || !b.path) throw new HttpError(422, "Send the file’s path.");
    await reviews.tick(req.params.slug, b.path, typeof b.blob === "string" ? b.blob : null, b.on !== false);
    return { ok: true };
  });
  app.post("/api/page/issue/:slug/seen", async (req: Req) => {
    if (!fromPage(req)) throw new HttpError(403, "Only desk’s page marks Changes seen.");
    const commit = (req.body as { commit?: unknown } | null)?.commit;
    if (typeof commit !== "string" || !commit) throw new HttpError(422, "Send the commit Changes showed.");
    await reviews.see(req.params.slug, commit);
    return { ok: true };
  });
  app.get("/api/page/issue/:slug/changes/file", async (req: Req) => pages.changedFilePage(req.params.slug, req.query.commit ?? "", req.query.path ?? ""));
  app.get("/api/page/issues", async (req) => pages.issuesPage("", rawQuery(req)));
  app.get("/api/page/issues/:tab", async (req: Req) => {
    if (!pages.TABS.includes(req.params.tab)) throw new HttpError(404, "No such tab.");
    return pages.issuesPage(req.params.tab, rawQuery(req));
  });
  app.get("/api/page/team/:slug", async (req: Req) => pages.teamPage(req.params.slug));
  app.get("/api/page/team/:slug/issues", async (req: Req) => pages.issuesPage("", rawQuery(req), req.params.slug));
  app.get("/api/page/team/:slug/issues/:tab", async (req: Req) => {
    if (!pages.TABS.includes(req.params.tab)) throw new HttpError(404, "No such tab.");
    return pages.issuesPage(req.params.tab, rawQuery(req), req.params.slug);
  });
  app.get("/api/page/team/:slug/projects", async (req: Req) => pages.projectsPage(req.params.slug));
  app.get("/api/page/teams", async () => pages.teamsPage());
  app.get("/api/page/agent/:name", async (req: Req) => pages.agentPage(req.params.name));
  app.get("/api/page/project/:slug", async (req: Req) => pages.projectPage(req.params.slug, rawQuery(req)));
  app.get("/api/page/projects", async () => pages.projectsPage());
  app.get("/api/page/search/fields", async () => fields.fields());
  app.post("/api/page/search/log", async (req: Req) => { await searchlog.add(req.body ?? {}); return { ok: true }; });
  app.get("/api/page/search/log", async (req: Req) => ({ searches: await searchlog.recent(Number(req.query.days) || 7) }));
  app.get("/api/page/search/chats", async () => ({ chats: await sessions.catalog() }));
  app.get("/api/page/search", async (req: Req) => pages.searchPage(req.query.q ?? "", req.query.kind ?? ""));
  app.get("/api/page/file/:slug/:name", async (req: Req) => pages.filePage(req.params.slug, req.params.name));
  // The Inbox's rows, newest first, for an agent or a script: the app holds them itself (inbox.ts).
  app.get("/api/inbox", async () => pages.inboxRows());
  // A Slack thread's or a mail thread's messages, as its Inbox row opens them: the app holds no notices.
  app.get("/api/page/thread", async (req: Req) => pages.threadPage(req.query.id ?? ""));
  // Writing in a thread's open row starts its chat, which carries the thread (threads.ts); the row opens on the chat.
  app.post("/api/threads/chat", async (req: Req) => {
    if (!fromPage(req)) throw new HttpError(403, "Only desk’s page starts a thread’s chat.");
    const { thread, text } = (req.body ?? {}) as { thread?: string; text?: string };
    const chat = await threads.startChat(String(thread ?? ""), String(text ?? ""));
    sync.frameChanged();
    return { chat: chat.id, session: chat.session };
  });
  // The thread as it stands now, for its chat's Claude to read again: from Slack or Gmail, the user's own messages too.
  // A thread a chat follows reads on after desk pruned its notices.
  app.get("/api/threads/:id", async (req: Req, reply: FastifyReply) => {
    const id = req.params.id;
    if (!threads.IS.test(id) || (!(await notices.ofThread(id)).length && !(await chats.follower(id)))) throw new HttpError(404, "No such thread.");
    return reply.type("text/plain; charset=utf-8").send(threads.asText(await threads.whole(id)));
  });
  // A thread the chat follows, attached by its model on the user's word, by the thread's link or desk's id for it, and
  // let go of (chats.ts, follow): one way, the chat's own call ("the model will handle call to api endpoint", the user,
  // 3 Nov). The attach answers with the thread whole, for the model to read.
  const threadOf = async (req: Req, attaching: boolean) => {
    if (!chats.exists(req.params.id)) throw new HttpError(404, "No such chat");
    const { thread } = (req.body ?? {}) as { thread?: unknown };
    try {
      return await threads.idOf(String(thread ?? ""), attaching);
    } catch (error) {
      if (error instanceof threads.Refused) throw new HttpError(422, error.message);
      throw error;
    }
  };
  app.post("/api/chats/:id/threads", async (req: Req) => {
    const thread = await threadOf(req, true);
    const { chat, from } = await chats.follow(req.params.id, thread);
    const moved = from ? ` It left the chat “${from.named || from.title}”, which followed it until now: a thread is one chat’s.` : "";
    return { thread, follows: chat.threads, says: `This chat follows ${thread} now.${moved} The thread as it stands, oldest first, is under text.`,
      text: threads.asText(await threads.whole(thread)) };
  });
  // A chat's labels for the pool's rules (chats.ts, setLabels), by the chat's id or its session's: from its composer's
  // chip, or from its agent, which knows its session as $DESK_SESSION (the desk skill, "Labels").
  app.patch("/api/chats/:id/labels", async (req: Req) => {
    try {
      const chat = await chats.setLabels(req.params.id, ((req.body ?? {}) as { labels?: unknown }).labels);
      return { chat: chat.id, labels: chat.labels ?? {} };
    } catch (error) {
      if (error instanceof chats.NoChat) throw new HttpError(404, error.message);
      if (error instanceof chats.BadLabel) throw new HttpError(422, error.message);
      throw error;
    }
  });
  // An agent's word on the turn a script's message started: needs, an Inbox row; or not, none (chats.ts, noted).
  app.post("/api/chats/:id/inbox", async (req: Req) => {
    const body = (req.body ?? {}) as { needs?: unknown };
    if (typeof body.needs !== "boolean") throw new HttpError(422, "needs is true or false");
    try {
      const chat = await chats.noted(req.params.id, body.needs);
      return { chat: chat.id, says: body.needs ? "The turn goes to the user's Inbox." : "The turn stays in its chat, with no Inbox row." };
    } catch (error) {
      if (error instanceof chats.NoChat) throw new HttpError(404, error.message);
      throw error;
    }
  });
  app.delete("/api/chats/:id/threads", async (req: Req) => {
    const thread = await threadOf(req, false);
    try {
      const chat = await chats.letGo(req.params.id, thread);
      return { thread, follows: chat.threads ?? [], says: `This chat no longer follows ${thread}: its next message goes through desk’s firewall to a row of its own.` };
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
    const thread = await threadOf(req, false);
    try {
      const chat = await chats.setSubscribed(req.params.id, thread, (req.body as { on?: unknown }).on !== false);
      return { thread, unsubscribed: chat.unsubscribed ?? [] };
    } catch (error) {
      if (error instanceof chats.NotFollowed) throw new HttpError(404, error.message);
      throw error;
    }
  });
  // A reply to the thread, as the user, only on their word (replies.ts): the Claude of the chat following it, asked by the
  // user, puts its draft in their box above the composer, the text as the request's body, as a section's; the user's
  // Enter or Send there, from desk's page alone, posts it, the text as they left it. Claude has no call that sends. A
  // draft in a turn the thread's new message started is refused, since nobody asked for it (wakes.ts, inWake).
  app.register(async (raw) => {
    raw.removeContentTypeParser("application/x-www-form-urlencoded");
    raw.addContentTypeParser("*", { parseAs: "string" }, (_req, body, done) => done(null, body));
    raw.put("/api/threads/:id/draft", async (req: Req) => {
      const id = req.params.id;
      if (!threads.IS.test(id)) throw new HttpError(404, "No such thread.");
      if (id.startsWith("jira:")) throw new HttpError(422, "desk posts nothing to Jira: a comment on a ticket is yours to write, or the chat’s with your word through the jira skill.");
      const chat = await chats.follower(id);
      if (!chat) throw new HttpError(404, "No chat follows this thread, so no box would show your draft: follow it from this chat first, as “A chat's threads” says.");
      if (wakes.inWake(chat.session)) throw new HttpError(409, "This turn is the thread's: its new message started it, not the user, who asked for no reply. desk takes a draft only in a turn the user started. Say in your line what you would answer, if anything: they ask for a draft when they want one.");
      const text = typeof req.body === "string" ? req.body : String(((req.body ?? {}) as { text?: unknown }).text ?? "");
      const r = await replies.draft(id, text);
      return { reply: r.id, whom: r.whom, says: `It is in the user's box above their composer${r.whom ? `, ${r.whom}` : ""}, tagged Claude's draft: they may edit it, and only their Enter posts it. A newer one you put replaces it.` };
    });
  });
  app.post("/api/replies/:id/send", async (req: Req) => {
    if (!fromPage(req)) throw new HttpError(403, "Only your Send on its card in desk sends a reply.");
    const r = await replies.send(req.params.id, String(((req.body ?? {}) as { text?: unknown }).text ?? ""));
    return { state: r.state, link: r.link, error: r.error };
  });
  // Your own reply, from the box under the thread's pane or above the composer of the chat following it: it goes at
  // once, as you, from desk's page alone (replies.ts, yours). whom is where the box said it goes, kept on the reply once
  // desk pruned the thread's notices.
  app.post("/api/threads/:id/send", async (req: Req) => {
    if (!fromPage(req)) throw new HttpError(403, "Only your box in desk sends a reply.");
    const id = req.params.id;
    if (!threads.IS.test(id) || (!(await notices.ofThread(id)).length && !(await chats.follower(id)))) throw new HttpError(404, "No such thread.");
    if (id.startsWith("jira:")) throw new HttpError(422, "desk posts nothing to Jira.");
    const { text, whom } = (req.body ?? {}) as { text?: unknown; whom?: unknown };
    const r = await replies.yours(id, String(text ?? ""), typeof whom === "string" ? whom : "");
    return { state: r.state, link: r.link };
  });
  app.delete("/api/replies/:id", async (req: Req) => {
    if (!fromPage(req)) throw new HttpError(403, "Only its card in desk discards a reply.");
    await replies.discard(req.params.id);
    return { discarded: true };
  });
  // Your click on a reaction in a thread's pane, or on an emoji under the mouse: added or taken back in Slack as you
  // (threads.ts, react). Only desk's page sends it, as only your Send posts a reply: Claude has no call that acts in Slack.
  app.post("/api/reactions", async (req: Req) => {
    if (!fromPage(req)) throw new HttpError(403, "Only your click in desk reacts in Slack.");
    const { message, name, on } = (req.body ?? {}) as { message?: unknown; name?: unknown; on?: unknown };
    if (typeof message !== "string" || !/^slack:[A-Z0-9]+:\d+\.\d+$/.test(message)) throw new HttpError(400, "message is a Slack message's id, slack:<channel>:<ts>.");
    if (typeof name !== "string" || !/^[\w+'.-]+(::skin-tone-[2-6])?$/.test(name)) throw new HttpError(400, "name is the emoji's name in Slack, such as eyes or +1.");
    await threads.react(message, name, on !== false);
    return { reacted: on !== false };
  });
  // The workspace's own emoji, for the pane's picker, by name, each its picture's address; none on a test desk.
  app.get("/api/slack/emoji", async () => ({ emoji: await threads.workspaceEmoji() }));
  // The firewall's verdict on each mail that came since a time, for muse's bin/mail-daily, which reads them at 08:00
  // rather than judging the day's mail again (firewall.ts): by Gmail's own id, now (it popped up, and its row is in the
  // Inbox), later (its row in the Inbox, with no pop-up, and worth the report), dropped (an ordinary topic, the why naming it), or null while the firewall has yet
  // to judge it. A mail desk does not list, as one from before KEEP_DAYS or while desk was down long, has no verdict here.
  // No mail's text: bin/mail-daily reads that from Gmail.
  app.get("/api/mail/verdicts", async (req: Req) => {
    const since = Number(req.query.since ?? Date.now() / 1000 - 86400);
    if (!Number.isFinite(since)) throw new HttpError(400, "since is a time in seconds, as Unix counts it.");
    return {
      mails: (await notices.since("mail", since)).map((n) => ({
        id: n.id.slice("mail:".length), thread: n.thread.slice("mail:".length), at: n.at, verdict: n.verdict, why: n.why,
      })),
    };
  });
  // A made-up login that ended, or held again, on a test desk, which connects to neither Slack nor Gmail (logins.ts).
  app.post("/api/logins", async (req: Req) => {
    if (!TEST) throw new HttpError(403, "Only a test desk takes a made-up login.");
    const b = (req.body ?? {}) as { source?: string; ended?: boolean; why?: string };
    const source = b.source === "mail" ? "mail" : "slack";
    if (b.ended === false) await logins.holds(source);
    else await logins.end(source, typeof b.why === "string" && b.why ? b.why : "made up, on a test desk");
    return { ended: logins.of(source) };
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
  app.get("/api/picks", async (req: Req) => {
    const days = Number((req.query as { days?: string }).days ?? 30);
    if (!Number.isFinite(days) || days <= 0) throw new HttpError(400, "days is a number of days back, such as 30.");
    return pick.report(days);
  });
  // A made-up notice, on a test desk alone, which connects to neither Slack nor Gmail (config.ts, CONNECT): a test of
  // the Inbox's rows and pop-ups writes its own. 8790's come only from its connectors.
  app.post("/api/notices", async (req: Req) => {
    if (!TEST) throw new HttpError(403, "Only a test desk takes made-up notices.");
    const b = (req.body ?? {}) as Record<string, unknown>;
    const text = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : "");
    const source = b.source === "mail" ? "mail" : b.source === "jira" ? "jira" : "slack";
    const id = text("id") || `${source}:test:${Date.now()}`;
    const verdict = ["now", "later", "dropped"].includes(text("verdict")) ? (text("verdict") as notices.Verdict) : null;
    const n = { id, source, thread: text("thread") || id, place: text("place") || (source === "mail" ? "mail" : source === "jira" ? "IGH-333" : "DM"), who: text("who") || "someone",
      text: text("text"), link: text("link"), at: typeof b.at === "number" ? b.at : Date.now() / 1000, verdict, why: text("why") } as const;
    // Its made-up reactions and files, for the thread's pane, which reads them from Slack on 8790 (threads.ts, pane)
    const list = (k: string) => (Array.isArray(b[k]) ? (b[k] as Record<string, unknown>[]).filter((x) => x && typeof x === "object") : []);
    threads.makeUp(id, {
      reactions: list("reactions").map((r) => ({ name: String(r.name ?? "+1"), count: Number(r.count ?? 1), mine: r.mine === true })),
      files: list("files").map((f) => ({ name: String(f.name ?? "a file"), kind: String(f.kind ?? "File"), size: typeof f.size === "number" ? f.size : null, link: String(f.link ?? "") })),
    });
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

  // An issue's own file: Markdown and D2 open as a document, the app's file page; anything else is served as is.
  app.get("/issue/:slug/f/:name", async (req: Req, reply) => {
    const path = pages.issueFile(req.params.slug, req.params.name);
    if (!path) throw new HttpError(404, "Not Found");
    return [".md", ".d2"].includes(extname(path)) ? web.index(reply) : web.sendFile(reply, path);
  });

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

  // --- teams
  app.post("/teams", async (req: Req, reply) => {
    const title = words(field(req, "title"));
    if (!title) throw new HttpError(422, "A team needs a title.");
    const t = { slug: await teams.newSlug(title), title, state: "active", created: store.now(), aliases: "", body: "" };
    await teams.save(t);
    return reply.redirect(`/team/${t.slug}`, 303);
  });

  app.post("/team/:slug/set", async (req: Req, reply) => {
    const slug = await teams.resolve(req.params.slug);
    if (!slug) throw new HttpError(404, "That team is gone.");
    const p = await teams.load(slug);
    const name = field(req, "field", null);
    let value = field(req, "value");
    if (name === "slug") return reply.redirect(`/team/${(await api.renameTeam(p, value)).slug}`, 303);
    if (name === "state") {
      if (!teams.STATES.includes(value)) throw new HttpError(422, `state cannot be ${value}`);
    } else if (name === "title") {
      value = words(value);
      if (!value) throw new HttpError(422, "A title cannot be empty.");
    } else if (name === "body") value = value.replace(/\r\n/g, "\n");
    else throw new HttpError(422, `No field ${name}.`);
    (p as unknown as Record<string, string>)[name] = value;
    await teams.save(p);
    return reply.redirect(`/team/${slug}`, 303);
  });

  // --- a project's field, from its page, as a team's above; agents PATCH /api/projects/<slug>.
  app.post("/project/:slug/set", async (req: Req) => {
    const slug = req.params.slug;
    if (!(await projects.exists(slug))) throw new HttpError(404, "That project is gone.");
    const p = await projects.load(slug);
    const name = field(req, "field", null);
    let value: string | null = field(req, "value");
    if (name === "status") {
      if (!projects.STATUSES.includes(value)) throw new HttpError(422, `status cannot be ${value}`);
    } else if (name === "title") {
      value = words(value);
      if (!value) throw new HttpError(422, "A title cannot be empty.");
    } else if (name === "body") value = value.replace(/\r\n/g, "\n");
    else if (name === "team") {
      value = value ? await teams.resolve(value) ?? fail(`No team ${value}.`) : null;
    } else if (name === "start" || name === "target") {
      value = value ? periods.parse(value) : null;
      if (field(req, "value") && !value) throw new HttpError(422, `“${field(req, "value")}” is no date: try May 2027, Q4 or 20/05/2027.`);
    } else throw new HttpError(422, `No field ${name}.`);
    (p as unknown as Record<string, string | null>)[name] = value;
    await projects.save(p);
    return { ok: true };
  });

  // A project's update, posted from its Activity's composer, which takes the place of its draft; and the draft thrown away.
  app.post("/project/:slug/update", async (req: Req) => {
    if (!(await projects.exists(req.params.slug))) throw new HttpError(404, "That project is gone.");
    const health = field(req, "health"), body = field(req, "body").replace(/\r\n/g, "\n").trim();
    if (!updates.HEALTHS.includes(health)) throw new HttpError(422, `health cannot be ${health}`);
    if (!body) throw new HttpError(422, "Write the update first.");
    return updates.post(req.params.slug, health, body);
  });

  app.post("/project/:slug/draft/discard", async (req: Req) => {
    await updates.discard(req.params.slug);
    return { ok: true };
  });

  // A project's milestones, from its page: a new one, a field of one or its place (position), and a delete.
  app.post("/project/:slug/milestones", async (req: Req) => {
    if (!(await projects.exists(req.params.slug))) throw new HttpError(404, "That project is gone.");
    const title = words(field(req, "title"));
    if (!title) throw new HttpError(422, "A milestone needs a name.");
    return projects.addMilestone(req.params.slug, title, null);
  });

  app.post("/project/:slug/milestone/:id/set", async (req: FastifyRequest<{ Params: { slug: string; id: string } }>) => {
    const m = await projects.milestone(req.params.id);
    if (!m || m.project !== req.params.slug) throw new HttpError(404, "That milestone is gone.");
    const name = field(req as Req, "field", null), value = field(req as Req, "value");
    if (name === "title") {
      if (!words(value)) throw new HttpError(422, "A name cannot be empty.");
      m.title = words(value);
    } else if (name === "body") m.body = value.replace(/\r\n/g, "\n");
    else if (name === "target") {
      m.target = value ? periods.parse(value) : null;
      if (value && !m.target) throw new HttpError(422, `“${value}” is no date: try May 2027, Q4 or 20/05/2027.`);
    } else if (name === "position") {
      await projects.moveMilestone(m, Number(value));
      return { ok: true };
    } else throw new HttpError(422, `No field ${name}.`);
    await projects.saveMilestone(m);
    return { ok: true };
  });

  app.post("/project/:slug/milestone/:id/delete", async (req: FastifyRequest<{ Params: { slug: string; id: string } }>) => {
    const m = await projects.milestone(req.params.id);
    if (!m || m.project !== req.params.slug) throw new HttpError(404, "That milestone is gone.");
    await projects.deleteMilestone(m);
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

  // Start: a chat starts on the issue, in its folder, and judges how much plan it needs (prompts.ts, JUDGE). Pressed on
  // desk's page in a folder Claude Code does not trust yet, desk trusts it and starts again, so one press does it.
  app.post("/issue/:slug/start", async (req: Req, reply) => {
    const slug = req.params.slug, i = await store.load(slug);
    if (chats.sessionOfIssue(slug)) return back(reply, slug);
    try {
      try {
        await agents.start(i, store.folder(slug));
      } catch (error) {
        if (!(error instanceof agents.TrustError) || !fromPage(req)) throw error;
        try {
          agents.trust(agents.workdir(i));
        } catch (failed) {
          return back(reply, slug, (failed as Error).message, true);
        }
        await agents.start(i, store.folder(slug));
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

  // Go, on a plan in review: the issue's session carries it out, as "go" said in its chat tells it to, and the issue is
  // In progress again. From the Inbox you stay in the Inbox, as after Approve.
  app.post("/issue/:slug/go", async (req: Req, reply) => {
    const slug = req.params.slug, i = await store.load(slug);
    const fromInbox = field(req, "src") === "inbox";
    const before = fromInbox ? (await pages.notifications(await store.loadAll(), slug)).map((n) => n.slug) : []; // with the one open
    const stay = (message: string | null = null) => back(reply, slug, message, false, fromInbox);
    if (i.state !== "review" || !chats.sessionOfIssue(slug)) return stay("Only a plan in review can be told to go.");
    try {
      await agents.say(i, "go");
    } catch (error) {
      return stay((error as Error).message);
    }
    await store.move(i, { state: "running" });
    return fromInbox ? onward(reply, before, slug, `Go: ${i.title}`) : back(reply, slug);
  });

  // Approve, the gate. When the issue's session said how its work lands (land.ts, Lands), desk runs those steps itself,
  // the ones you left ticked, and the issue is done with no turn of the session's: "approve means just mark the issue
  // done instead of another round of agent" (the user, 22 Oct). A step that fails wakes the session with its output, to
  // land the work itself, such as by resolving a rebase onto main that conflicts. A session that never said lands the
  // work by its repo's rules, and the issue shows Landing until the session says, through the API, that it landed. With
  // nothing to land, no repo or no session, it is done at once. A session in a worktree desk made cannot merge, so desk
  // merges for it. Either way, an issue with a sub-issue still open waits on it instead of Done (issues.ts,
  // landedState). From the Inbox you stay in the Inbox: the next notification opens.
  app.post("/issue/:slug/approve", async (req: Req, reply) => {
    const slug = req.params.slug, i = await store.load(slug);
    const fromInbox = field(req, "src") === "inbox";
    const before = fromInbox ? (await pages.notifications(await store.loadAll(), slug)).map((n) => n.slug) : []; // with the one open
    const stay = (message: string | null = null, trust = false) => back(reply, slug, message, trust, fromInbox);
    if (i.state !== "review") return stay("Only an issue in review can be approved.");
    // A test desk runs no landing step and wakes no session to land it: either would land the work in the user's real
    // repos. The issue moves as Approve would move it, so the button can be tested.
    if (TEST) {
      await store.move(i, { ...(await store.landedState(i)), landed: "nothing ran, on a test desk" });
      return fromInbox ? onward(reply, before, slug, `Approved on a test desk: ${i.title}`) : back(reply, slug);
    }
    let message = `Approved: ${i.title}`;
    const lands = land.landsOf(i);
    if (lands) {
      // The steps you unticked, by their place: "1,3".
      const skip = new Set(field(req, "skip").split(",").filter(Boolean).map(Number));
      if (!(await store.move(i, { state: "landing", landing: store.now() }))) return stay("Someone else moved the issue meanwhile.");
      const { ran, ok, restart } = await land.runSteps(i, lands.steps, skip);
      if (ok) {
        const last = ran.filter((r) => !r.skipped).at(-1);
        const landed = lands.landed || last?.output.split("\n").at(-1) || (last ? "steps ran" : "nothing to land");
        const pr = landed.match(api.PULL);
        await store.move(i, { ...(await store.landedState(i)), landed, ...(pr && !i.link && { link: pr[0] }) });
        message = `Landed: ${i.title}` + restart();
      } else if (chats.sessionOfIssue(slug)) {
        try {
          await agents.landFailed(i, store.folder(slug), land.told(ran));
          message = `A step failed, so the session lands it: ${i.title}` + restart();
        } catch (error) {
          await store.move(i, { state: "review", review_of: "result" });
          return stay(`A step failed, and ${(error as Error).message}` + restart());
        }
      } else {
        await store.move(i, { state: "review", review_of: "result" });
        return stay(`A step failed: ${ran.find((r) => r.code)?.step}` + restart());
      }
      return fromInbox ? onward(reply, before, slug, message) : back(reply, slug);
    }
    const chatted = Boolean(chats.sessionOfIssue(slug));
    try {
      if (chatted && (await land.worktree(i))) {
        message = await land.merge(i);
        Object.assign(i, await store.landedState(i));
      } else if (chatted && (await land.repo(i))) {
        await agents.land(i, store.folder(slug));
        i.state = "landing";
        i.landing = store.now();
        message = `Landing: ${i.title}`;
      } else Object.assign(i, await store.landedState(i));
    } catch (error) {
      if (error instanceof land.MainMoved) {
        try {
          await agents.say(i, `Approved, but ${error.message} Rebase onto it, resolve the conflicts, check the work again, then hand it over again: a fresh last report with the steps that land it.`);
        } catch (failed) {
          return stay(`${error.message} ${(failed as Error).message}`);
        }
        i.state = "running";
        message = `${error.message} The session rebases it: ${i.title}`;
      } else return stay((error as Error).message, error instanceof agents.TrustError);
    }
    await store.save(i);
    // On the issue's page its status says what happens next, Landing or Done.
    return fromInbox ? onward(reply, before, slug, message) : back(reply, slug);
  });

  // --- sessions: the corner's history, and New session
  // New session: a new chat, opened in the panel, whose session starts with its first message.
  app.post("/sessions/new", async () => ({ id: (await sessions.newSession()).session }));

  // --- the session panel (live.ts): its socket, and what it sends. Only desk's own page may write into a session.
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
      if (!fromDesk(req) || !live.SESSION_ID.test((req.params as { id: string }).id)) await reply.code(403).send();
    },
  }, (socket, req) => void live.connect(socket, (req.params as { id: string }).id));
  app.post("/api/live/:id/send", async (req: Req) => {
    mustBePage(req);
    const body = (req.body ?? {}) as unknown as live.Sent;
    if (!body.text?.trim() && !body.images?.length && !body.files?.length) throw new HttpError(422, "Nothing to send.");
    try {
      return await live.send(sessionOf(req), body);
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
    mustBePage(req);
    try {
      await live.interrupt(sessionOf(req));
    } catch (error) {
      throw new HttpError(409, (error as Error).message);
    }
    return { ok: true };
  });
  app.post("/api/live/:id/answer", async (req: Req) => {
    mustBePage(req);
    const body = (req.body ?? {}) as unknown as { ask: string; result: Record<string, unknown> };
    try {
      await live.answer(sessionOf(req), body.ask, body.result);
    } catch (error) {
      throw new HttpError(409, (error as Error).message);
    }
    return { ok: true };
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
    const { model, effort, picking } = (req.body ?? {}) as unknown as models.Pick & { picking?: boolean };
    try {
      // Auto model in an empty chat's menu takes the user's pick back.
      if (picking) return { ok: await chats.backToPick(sessionOf(req)) };
      await models.change(sessionOf(req), { ...(model ? { model } : {}), ...(effort ? { effort } : {}) });
    } catch (error) {
      throw new HttpError(422, (error as Error).message);
    }
    return { ok: true };
  });
  // The chip by the model's: Manual, or Auto, in which desk says next for the user as a turn ends (chats.ts, setAuto).
  app.post("/api/live/:id/auto", async (req: Req) => {
    mustBePage(req);
    const { auto } = (req.body ?? {}) as unknown as { auto?: unknown };
    if (typeof auto !== "boolean") throw new HttpError(422, 'Send "auto": true or false.');
    try {
      await chats.setAuto(sessionOf(req), auto);
    } catch (error) {
      if (!(error instanceof chats.NoChat)) throw error;
      throw new HttpError(422, error.message);
    }
    return { ok: true }; // the write tells the apps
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
      // its terminal ends with it, and Undo leaves it ended
      if (deleted !== false) void terminal.stop(terminal.nameOf(sessionOf(req))).catch((error) => console.error("ending a terminal", error));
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
  // The chip's menu: the models to pick from, the plan's 5-hour and weekly usage, and how full the session's context
  // is; the last two as desk last heard them, at once.
  app.get("/api/models", async () => {
    try {
      return await models.menu();
    } catch (error) {
      throw new HttpError(502, `Claude Code did not list its models: ${(error as Error).message}`);
    }
  });
  // seat's profiles for the status bar and the model menu's Usage: each with its numbers, the live one, and whether seat
  // switches on its own (seat.ts); null when seat is missing or failed. The bar's menu switches the live one, and turns
  // Auto switch on or off.
  app.get("/api/seat", async () => seat.profiles());
  app.post("/api/seat/switch", async (req: Req) => {
    const { name } = (req.body ?? {}) as unknown as { name?: string };
    if (!name) throw new HttpError(422, "Send the profile’s name, as {\"name\": \"work\"}.");
    return seat.use(name);
  });
  app.post("/api/seat/auto", async (req: Req) => {
    const { on } = (req.body ?? {}) as unknown as { on?: boolean };
    if (typeof on !== "boolean") throw new HttpError(422, "Send whether seat switches on its own, as {\"on\": true}.");
    return seat.auto(on);
  });
  // pool's room for the status bar: free memory above its floor, leases in use and free, the line, the brake
  // (poolstatus.ts); null when pool is down.
  app.get("/api/pool", async () => poolstatus.room());
  // Every Claude Code session on the machine, desk's and not, running or in pool's line, for the status bar's list
  // (poolstatus.ts, sessions); null when pool is down. Close ends one desk's host holds, from desk's page alone: its next
  // message starts it again.
  app.get("/api/pool/sessions", async () => poolstatus.sessions());
  app.post("/api/pool/sessions/:id/close", async (req: Req) => {
    mustBePage(req);
    if (!(await hosted.holds(req.params.id))) throw new HttpError(404, "desk's host holds no such session.");
    await hosted.close(req.params.id);
    return { ok: true };
  });
  app.get("/api/live/:id/files", async (req: Req) => live.files(sessionOf(req), req.query.q ?? ""));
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
  app.get("/api/live/:id/context", async (req: Req) => models.context(sessionOf(req)));
  // The chat's terminal (terminal.ts): the page starts it, and draws it over the WebSocket, ?cols=&rows= its size.
  app.post("/api/live/:id/terminal", async (req: Req) => {
    mustBePage(req);
    try {
      const { name, cwd } = await terminal.of(sessionOf(req));
      return await terminal.start(name, cwd);
    } catch (error) {
      if (error instanceof terminal.NoTerminal) throw new HttpError(404, error.message);
      throw error;
    }
  });
  // Claude's end of it, by the chat's id: the session starts as the page would start it, and every app opens it beside
  // the chat, for the user to watch Claude type into it with tt ("when i or the agent triggers it", 31 Oct).
  app.post("/api/chats/:id/terminal", async (req: Req) => {
    if (!chats.exists(req.params.id)) throw new HttpError(404, "No such chat");
    const chat = chats.load(req.params.id);
    try {
      const { name, cwd } = await terminal.of(chat.session);
      const started = await terminal.start(name, cwd);
      sync.showTerminal(chat.session);
      return started;
    } catch (error) {
      if (error instanceof terminal.NoTerminal) throw new HttpError(404, error.message);
      throw error;
    }
  });
  app.get("/api/live/:id/terminal/screen", {
    websocket: true,
    preValidation: async (req, reply) => {
      if (!fromDesk(req) || !live.SESSION_ID.test((req.params as { id: string }).id)) await reply.code(403).send();
    },
  }, (socket, req) => {
    const q = req.query as Record<string, string | undefined>;
    let name: string;
    try {
      name = terminal.nameOf((req.params as { id: string }).id);
    } catch (error) {
      return socket.close(4404, (error as Error).message);
    }
    void terminal.attach(socket, name, Number(q.cols), Number(q.rows));
  });

  // --- the app's live sync; a WebSocket is not bound by CORS, so another site could otherwise read every issue
  app.get("/api/sync", {
    websocket: true,
    preValidation: async (req, reply) => {
      if (!fromDesk(req)) await reply.code(403).send();
    },
  }, (socket, req) => void sync.connect(socket, req.query as Record<string, string | undefined>));

  // --- the session host (host.ts), which tells desk here what each session does (turns.ts)
  app.get("/api/host", {
    websocket: true,
    preValidation: async (req, reply) => {
      if (!fromDesk(req)) await reply.code(403).send();
    },
  }, (socket) => turns.connect(socket));

  return app;
}

