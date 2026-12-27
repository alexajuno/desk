// desk's JSON API, for the desk agent and for any Claude Code session (ported from desk/api.py; the desk skill, skills/desk,
// documents it for them).
//
//     GET    /api/issues?q=&state=      list and search issues
//     GET    /api/issues/<slug>         one issue, with its body and files
//     POST   /api/issues                create one: title, body, priority, state, parent, folder, labels ({"project": "desk"},
//                                       a value null taking one away; tags, as they were named until 17 Nov, too); team
//                                       and project, as they were before labels, set the labels project and epic
//     PATCH  /api/issues/<slug>         set any of those fields; its session also says where its work landed (landed),
//                                       or with its last report, the steps Approve runs to land it (lands); a body sets
//                                       the sections it holds
//     GET    /api/issues/<slug>/sections/<name>   one section of the issue's document, as Markdown
//     PUT    /api/issues/<slug>/sections/<name>   write it, the Markdown as the request's body; empty takes it out
//     POST   /api/sessions/<id>/move            the session's own move into another folder, {"folder": ...} (bin/move)
//     POST   /api/sessions/<id>/compact         the session's own compaction, {"focus": ...}, as its turn ends (bin/compact)
//     GET    /api/sessions/<id>                 the desk chat whose session this is, 404 when none
//     POST   /api/sessions/<id>/say             a message into that chat, running or rested: message, from (desk say)
//     GET    /api/sessions/<id>/follows         the links the chat follows (follows.ts; desk follow)
//     POST   /api/sessions/<id>/follows         follow one, taking it from the chat that had it: link
//     DELETE /api/sessions/<id>/follows         stop following one: link
//     GET    /api/follows                       every follow
//     POST   /api/chats                         a script's new chat on {message, agent?, title?, folder?, model?, from?}; check
//                                               only says whether it could start (desk chat)
//     POST   /api/news                          one event of broker's, as JSON (desk news)
//     GET    /api/sessions/<id>/comments        the threads on its diff lines, each with its comments (comments.ts)
//     POST   /api/sessions/<id>/comments/<thread>   the session's answer on a thread: body, and resolve with fixed_in once
//                                                  a commit fixed it
//     POST   /api/issues/<slug>/chat    hand work on to its chat: message, from, and model for a chat this call starts
//     POST   /api/issues/<slug>/start   start its own session in the background
//     POST   /api/sessions/<id>/test    a test desk for its folder, {"folder": ...}: its address (testdesks.ts); 8790
//                                       keeps running main
//     DELETE /api/sessions/<id>/test    give it back
//     POST   /api/issues/<slug>/packages  composer require, remove or update in the worktree's lock, in the stack's container
//                                       (packages.ts)
//     GET    /api/settings              desk's settings (settings.ts)
//     PATCH  /api/settings              set any of them
//     GET    /api/agents                the user's own agents, whom a chat can be with (roster.ts)
//     POST   /api/agents/<name>/say     a script's message for the user: message, from; a new chat with the agent passes it on,
//                                        or, from "<role> · <subject>", that agent's chat on the subject
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import * as agents from "./agents.ts";
import * as changes from "./changes.ts";
import * as chats from "./chats.ts";
import * as comments from "./comments.ts";
import * as conversation from "./conversation.ts";
import * as follows from "./follows.ts";
import * as harness from "./harness.ts";
import * as held from "./held.ts";
import * as hosted from "./hosted.ts";
import * as issuelinks from "./issuelinks.ts";
import * as issuecomments from "./issuecomments.ts";
import { HOME, PORT } from "./config.ts";
import * as db from "./db.ts";
import * as store from "./issues.ts";
import { byRank, type Issue } from "./issues.ts";
import { ofIssue } from "./owners.ts";
import * as packages from "./packages.ts";
import { Refused } from "./threads.ts";
import { HttpError } from "./pages.ts";
import { fill, HANDED } from "./prompts.ts";
import * as roster from "./roster.ts";
import { find } from "./search.ts";
import { EFFORTS, type Effort } from "./settings.ts";
import * as settings from "./settings.ts";
import * as labels from "./labels.ts";
import * as sudo from "./sudo.ts";
import * as teammates from "./teammates.ts";
import * as testdesks from "./testdesks.ts";
import * as transcript from "./transcript.ts";
import * as calendar from "./calendar.ts";

const OPEN = store.STATES.filter((s) => s !== "done" && s !== "dropped");

export function asJson(i: Issue, full = false) {
  const data: Record<string, unknown> = {
    id: store.idOf(i), slug: i.slug, title: i.title, state: i.state, priority: i.priority, parent: i.parent, labels: i.labels ?? {}, links: i.links ?? [], folder: i.folder,
    session: chats.sessionOfIssue(i.slug), created: i.created, updated: i.updated ? Number(i.updated) : null, url: `/issue/${i.slug}`, // its chat's session
  };
  if (i.state === "waiting") Object.assign(data, { waiting_on: i.waiting_on, waiting_since: i.waiting_since });
  if (i.state === "done" && i.landed) data.landed = i.landed;
  if (i.lands) data.lands = JSON.parse(i.lands);
  if (full) Object.assign(data, { files: store.files(i.slug), screens: store.screens(i.slug), body: i.body });
  return data;
}

async function loadIssue(slug: string): Promise<Issue> {
  if (!(await store.exists(slug))) throw new HttpError(404, `No issue ${slug}. List them with GET /api/issues?q=<words>.`);
  return store.load(slug);
}

const FIELDS = ["title", "body", "priority", "state", "parent", "team", "project", "folder", "waiting_on", "landed"];
export const PULL = /https:\/\/github\.com\/\S+\/pull\/\d+/;

// The fields the body sends, as pydantic read them: strings or null, the rest left out.
function given(body: unknown, names: string[]): Record<string, string | null> {
  if (body === undefined || body === null) body = {};
  if (typeof body !== "object" || Array.isArray(body)) throw new HttpError(422, "Send the fields as a JSON object.");
  const found: Record<string, string | null> = {};
  for (const [name, value] of Object.entries(body as Record<string, unknown>)) {
    if (!names.includes(name)) continue;
    if (value !== null && typeof value !== "string") throw new HttpError(422, `${name} must be a string`);
    found[name] = typeof value === "string" ? value.trim() : null;
  }
  return found;
}

const expand = (path: string) => (path.startsWith("~") ? join(HOME, path.slice(1)) : path);
const isDir = (path: string) => existsSync(path) && statSync(path).isDirectory();

async function apply(i: Issue, fields: Record<string, string | null>) {
  if (fields.state === "planning") fields.state = "running"; // the name the In progress state had before 15 Oct
  if (fields.state === "triage") fields.state = "backlog"; // Triage left on 16 Nov, for a chat still sending it
  for (const [name, allowed] of [["priority", store.PRIORITIES], ["state", store.STATES]] as const)
    if (name in fields && !allowed.includes(fields[name] as string)) throw new HttpError(422, `${name} must be one of: ${allowed.join(", ")}`);
  if (fields.state === "landing" && i.state !== "landing") throw new HttpError(422, "Only Approve lands an issue: the user presses it in desk.");
  if (fields.waiting_on && (fields.state ?? i.state) !== "waiting")
    throw new HttpError(422, 'waiting_on is for an issue in waiting: send "state": "waiting" with it');
  if (fields.landed && (fields.state ?? i.state) !== "done")
    throw new HttpError(422, 'landed is for an issue done: send "state": "done" with it');
  // A session that landed its work says where, which Done shows: the commit, or the pull request, which becomes the
  // issue's link.
  const pr = fields.landed?.match(PULL);
  if (pr && !i.link) i.link = pr[0];
  // Landed, an issue with a sub-issue still open waits on it instead of Done, so Approve closes none (issues.ts,
  // landedState).
  if (i.state === "landing" && fields.state === "done") Object.assign(fields, await store.landedState(i));
  if (i.state === "landing" && fields.state && fields.state !== "landing") i.lands = null;
  if ("title" in fields && !fields.title) throw new HttpError(422, "title cannot be empty");
  if (fields.parent) fields.parent = await store.slugOf(fields.parent);
  const parent = fields.parent;
  if (parent) {
    const all = await store.loadAll();
    if (!all.has(parent)) throw new HttpError(422, `No issue ${parent} to be the parent.`);
    if (parent === i.slug || store.descendants(all, i.slug).includes(parent)) throw new HttpError(422, `${parent} is ${i.slug} or under it, so it cannot be its parent.`);
  }
  if (fields.folder && !isDir(expand(fields.folder))) throw new HttpError(422, `No folder ${fields.folder}. Find one with GET /api/folders?q=<name>.`);
  if ("body" in fields) fields.body = store.withSections(i.body, fields.body || "");
  // A team or a project an agent still sends is the label that replaced it on 17 Nov (labels.ts).
  const { team, project, ...rest } = fields;
  if ("team" in fields) i.labels = labels.changed(i.labels, { project: team });
  if ("project" in fields) i.labels = labels.changed(i.labels, { epic: project });
  const target = i as unknown as Record<string, string | null>;
  for (const [name, value] of Object.entries(rest)) target[name] = ["parent", "folder", "waiting_on", "landed"].includes(name) ? value || null : value;
}

async function refusing<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof Refused) throw new HttpError(422, error.message);
    if (error instanceof issuelinks.NoLink) throw new HttpError(404, error.message);
    throw error;
  }
}

async function linksOf(body: unknown): Promise<string[]> {
  const sent = (body as { links?: unknown } | null)?.links ?? [];
  if (!Array.isArray(sent) || sent.some((link) => typeof link !== "string")) throw new HttpError(422, "links must be a list of strings");
  return [...new Set(await refusing(() => Promise.all((sent as string[]).map(issuelinks.read))))];
}

// The labels the body sends, as labels.ts reads them, under labels or tags, their name until 17 Nov, which agents still send.
function applyLabels(i: Issue, body: unknown) {
  const b = body as Record<string, unknown> | null;
  for (const sent of [b?.tags, b?.labels]) if (sent !== undefined) i.labels = labels.changed(i.labels, labels.changesOf(sent));
}

// How the work lands, which a session sends with its last report, and Approve runs (land.ts, approvable): {"steps":
// [<bash commands>], "landed": <where it will have landed>}, or null to take it back. Nothing to land is done at once,
// as Approve would leave it, since Approve would only press Done for you: "i just wanna remove that manual step when we both know that it's done" (the user, 30 Oct).
async function applyLands(i: Issue, body: unknown) {
  if (!body || typeof body !== "object" || !("lands" in body)) return;
  const lands = (body as { lands: unknown }).lands;
  if (lands === null) {
    i.lands = null;
    return;
  }
  const shape = 'lands is {"steps": ["<a bash command>", ...], "landed": "<where the work will have landed>"}, with "steps": [] for nothing to land, and "state": "running", or "waiting" with its "waiting_on", when Approve does not finish the issue';
  if (typeof lands !== "object" || Array.isArray(lands)) throw new HttpError(422, shape);
  const { steps, landed, state = "done", waiting_on } = lands as Record<string, unknown>;
  if (!Array.isArray(steps) || !steps.every((s) => typeof s === "string") || (landed !== undefined && landed !== null && typeof landed !== "string"))
    throw new HttpError(422, shape);
  if (state !== "done" && state !== "running" && state !== "waiting") throw new HttpError(422, `lands leaves the issue "done", "running" or "waiting", not ${JSON.stringify(state)}.`);
  const whom = typeof waiting_on === "string" ? waiting_on.trim() : "";
  if ((state === "waiting") !== Boolean(whom)) throw new HttpError(422, 'lands names who the issue waits on, "waiting_on", with "state": "waiting" and only then.');
  const kept = (steps as string[]).map((s) => s.trim()).filter(Boolean);
  if (!kept.length && state !== "done") throw new HttpError(422, `Approve has nothing to run, so send no lands while the issue stays open${state === "waiting" ? ': send "state": "waiting" with its "waiting_on" on their own' : ""}.`);
  // A question a chat answered while its issue was still in the backlog is done, not dropped: its chat ends it with
  // nothing to land, with no accept first (the user, 16 Nov: "maybe just fix it automatically"). Work to land is
  // accepted first, in its folder.
  const answered = i.state === "backlog" && !kept.length;
  if (i.state === "backlog" && !answered)
    throw new HttpError(422, `${i.slug} is in the backlog: an answered question ends on "lands": {"steps": []}; work to land is accepted first, with its folder and "state": "running".`);
  if (i.state !== "running" && !answered) throw new HttpError(422, `lands is for an issue in progress, and ${i.slug} is ${i.state}.`);
  const where = typeof landed === "string" ? landed.trim() : "";
  i.lands = JSON.stringify({ steps: kept, ...(where && { landed: where }), ...(state !== "done" && { state }), ...(whom && { waiting_on: whom }) });
  if (kept.length) return;
  Object.assign(i, await store.landedState(i), { landed: where || "nothing to land" });
  const pr = where.match(PULL);
  if (pr && !i.link) i.link = pr[0];
}

// desk's own address as the request reached it, for the links desk writes into a chat.
export const baseOf = (req: FastifyRequest) => `${req.protocol}://${req.headers.host ?? "127.0.0.1"}`;

type Req = FastifyRequest<{ Params: { slug: string }; Querystring: Record<string, string> }>;
type SectionReq = FastifyRequest<{ Params: { slug: string; name: string } }>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

// The chat filing its own issue, by the id the call sends. A chat whose own issue is still open files any other in the
// backlog.
async function filer(id: string): Promise<chats.Chat> {
  const chat = chats.found(id);
  if (!chat) throw new HttpError(404, `No such chat: ${id}. Send the chat's id, or its session's, $CLAUDE_CODE_SESSION_ID.`);
  if (await holds(chat))
    throw new HttpError(409, `${id} already works its own issue, ${chat.issue}, and a chat works one issue: file this one in the backlog, ` +
      `then hand it to a chat of its own with POST /api/issues/<its slug>/chat.`);
  return chat;
}

// A chat works its one issue: it leaves that issue only once it is dropped, with nothing left in it ("each guy handles one thing and communicate and tell the others to handle the
// rest", the user, 29 Oct). Until then one chat worked issue after issue, and each it left still named it (29 Oct:
// IGH-314's portal issue, In review, showed the done cap issue in its chat's head).
async function holds(chat: chats.Chat, other = ""): Promise<boolean> {
  if (!chat.issue || chat.issue === other || !(await store.exists(chat.issue))) return false;
  return (await store.load(chat.issue)).state !== "dropped";
}

const MODEL = /^[\w.\[\]-]{1,80}$/;

export function routes(app: FastifyInstance) {
  calendar.routes(app);

  // Open issues unless state says otherwise (state=all, or a list such as state=running,waiting), in the backlog's
  // order; with q, the ones desk's search finds, best match first; label=key:value keeps those with the label (tag=, its
  // name until 17 Nov, too), and team= and project=, as they were before labels, the labels project and epic.
  app.get("/api/issues", async (req: Req) => {
    const { q = "", state = "", tag = "", team = "", project = "" } = req.query, label = req.query.label || tag;
    const wanted: Record<string, string> = { ...(team && { project: team }), ...(project && { epic: project }) };
    if (label) {
      const t = labels.parse(label);
      if (!t) throw new HttpError(422, `label is key:value, as project:desk; "${label}" is none.`);
      wanted[t[0]] = t[1];
    }
    const states = state === "all" ? store.STATES : state ? state.split(",") : OPEN;
    const issues = new Map([...(await store.loadAll())].filter(([, i]) => states.includes(i.state)
      && Object.entries(wanted).every(([k, v]) => i.labels?.[k] === v)));
    const found = q.trim() ? find(issues, q).map((h) => h.issue) : [...issues.values()].sort(byRank);
    return found.slice(0, 50).map((i) => asJson(i));
  });

  app.get("/api/issues/:slug", async (req: Req) => asJson(await loadIssue(req.params.slug), true));

  app.post("/api/issues", async (req, reply) => {
    const fields = given(req.body, FIELDS);
    if (!(fields.title ?? "").trim()) throw new HttpError(422, "title is required");
    // A chat files its own issue, sending its id or its session's ($CLAUDE_CODE_SESSION_ID), and desk binds the two in that one
    // call rather than trusting the chat with a second (17 Oct: one filed "Teammates in desk" and never bound it, so
    // the issue had no chat to settle it with): in the backlog, where the chat runs, or In progress in its folder, which
    // the chat moves into. Triage, where a chat's issue waited until 16 Nov, is the backlog now ("there is nothing really
    // special about the triage status", the user). Since 16 Nov this is the only way a chat takes an issue: POST /work left, and /desk in any chat
    // files and attaches as desk's agent did ("replace whatever desk needs to set things up with /desk skill").
    const sent = str(((req.body ?? {}) as Record<string, unknown>).chat);
    if ((req.body as Record<string, unknown> | null)?.state === "triage") fields.state = "backlog"; // an older chat's
    if (sent && fields.state && fields.state !== "backlog" && fields.state !== "running")
      throw new HttpError(422, 'chat attaches a chat to its own issue, filed in the backlog or running: park other work with no chat, and hand it on with POST /api/issues/<slug>/chat');
    if (sent && fields.state === "running" && !fields.folder)
      throw new HttpError(422, "An issue filed running needs its folder, which its chat moves into (find it with /api/folders?q=<name>).");
    const chat = sent ? await filer(sent) : null;
    const links = await linksOf(req.body);
    const i = store.blank(await store.newSlug(fields.title!), fields.title!);
    await apply(i, fields);
    applyLabels(i, req.body);
    if (chat && i.state === "running" && !isDir(agents.workdir(i)))
      throw new HttpError(422, `${i.folder} is no folder: find the issue's with /api/folders?q=<name>.`);
    if (links.length) i.links = [...links];
    if (chat) {
      await chats.bind(chat, i); // the issue and its chat, as one write
    } else await store.save(i);
    return reply.code(201).send(asJson(i, true));
  });

  // closed: the issues Settings > Workflow's automations closed with it, when there are any.
  app.patch("/api/issues/:slug", async (req: Req) => {
    const i = await loadIssue(req.params.slug), fields = given(req.body, FIELDS);
    const parked = i.state === "backlog" && !!chats.sessionOfIssue(i.slug);
    await apply(i, fields);
    applyLabels(i, req.body);
    // Accepted: a chat's issue in the backlog given its folder and "running" moves its chat into that folder, as POST
    // /work did until 16 Nov, so that the folder's CLAUDE.md, rules and skills load in the same session.
    const accepted = parked && i.state === "running";
    if (accepted && (!i.folder || !isDir(agents.workdir(i))))
      throw new HttpError(422, 'Send its folder with "state": "running", the folder its chat moves into (find it with /api/folders?q=<name>).');
    await applyLands(i, req.body);
    const closed = await store.save(i);
    const chat = accepted ? chats.found(chats.sessionOfIssue(i.slug) ?? "") : null; // by its new slug, after a rename
    if (chat) await chats.bind(chat, i);
    return { ...asJson(i, true), ...(closed.length ? { closed } : {}) };
  });

  app.post("/api/issues/:slug/links", async (req: Req) => {
    const i = await loadIssue(req.params.slug);
    const { link, from } = await refusing(() => issuelinks.add(i.slug, String((req.body as { link?: unknown } | null)?.link ?? "")));
    return { link, moved_from: from ? from.named || from.title : null };
  });
  app.delete("/api/issues/:slug/links", async (req: Req) => {
    const i = await loadIssue(req.params.slug);
    await refusing(() => issuelinks.remove(i.slug, String((req.body as { link?: unknown } | null)?.link ?? "")));
    return { ok: true };
  });

  // One section of the issue's document: Context or any other, as Markdown: curl -X PUT --data-binary @<file>.
  app.get("/api/issues/:slug/sections/:name", async (req: SectionReq, reply) => {
    const text = store.section(await loadIssue(req.params.slug), req.params.name);
    if (!text) throw new HttpError(404, `${req.params.slug} has no ## ${req.params.name} section.`);
    return reply.type("text/markdown; charset=utf-8").send(`${text}\n`);
  });

  app.get("/api/issues/:slug/changes", async (req: Req) => ({ changes: await changes.briefs(await ofIssue((await loadIssue(req.params.slug)).slug)) }));
  app.post("/api/issues/:slug/changes", async (req: Req) => {
    const i = await loadIssue(req.params.slug), b = (req.body ?? {}) as { folder?: unknown; branch?: unknown };
    if (typeof b.folder !== "string" || !b.folder) throw new HttpError(422, "Send the folder of the branch's checkout or worktree.");
    return { changes: await changes.put(await ofIssue(i.slug), expand(b.folder), typeof b.branch === "string" ? b.branch : undefined) };
  });
  app.delete("/api/issues/:slug/changes/:id", async (req: FastifyRequest<{ Params: { slug: string; id: string } }>) =>
    ({ changes: await changes.take(await ofIssue((await loadIssue(req.params.slug)).slug), req.params.id) }));

  // The threads on a session's diff lines, and its answer on one, which shows under the user's comment in Changes and in
  // the chat where the call was made (comments.ts).
  app.get("/api/sessions/:slug/comments", async (req: FastifyRequest<{ Params: { slug: string } }>) => comments.list(req.params.slug));
  app.post("/api/sessions/:slug/comments/:thread", async (req: FastifyRequest<{ Params: { slug: string; thread: string } }>) =>
    comments.answer(req.params.slug, req.params.thread, (req.body ?? {}) as Record<string, unknown>));

  app.register(async (raw) => {
    // The Markdown comes as it is, whatever type curl gave it (--data-binary sends a form's), or as JSON's text.
    raw.removeContentTypeParser("application/x-www-form-urlencoded");
    raw.addContentTypeParser("*", { parseAs: "string" }, (_req, body, done) => done(null, body));
    raw.put("/api/issues/:slug/sections/:name", async (req: SectionReq) => {
      const i = await loadIssue(req.params.slug), name = req.params.name;
      const sent = typeof req.body === "string" ? req.body : str(((req.body ?? {}) as Record<string, unknown>).text);
      if (!/^[\p{L}\p{N}][\p{L}\p{N} ’'-]*$/u.test(name)) throw new HttpError(422, `${name} is no section name: use words, such as Plan.`);
      try {
        store.setSection(i, name, store.sectionText(name, sent));
      } catch (error) {
        throw new HttpError(422, (error as Error).message);
      }
      await store.save(i);
      return { ...asJson(i), section: name, written: Boolean(sent.trim()) };
    });
  });

  app.get("/api/sessions/:slug/issue", async (req: Req) => {
    const slug = chats.issueOfSession(req.params.slug);
    if (!slug || !(await store.exists(slug))) throw new HttpError(404, "This chat has no issue.");
    return asJson(await store.load(slug));
  });

  // A session asks to move into another folder, so that Claude Code loads what it loads from there (bin/move, which prints
  // says). The note waits in the host while the turn ends, then starts the session in the folder, with no message of the
  // user's.
  app.post("/api/sessions/:slug/move", async (req: Req) => {
    harness.mustBeOn("harness_move");
    const id = req.params.slug, typed = str(((req.body ?? {}) as Record<string, unknown>).folder).trim();
    const folder = resolve(expand(typed));
    if (!typed || !isDir(folder)) throw new HttpError(422, `No folder ${typed}. Find one with GET /api/folders?q=<name>.`);
    const chat = chats.agentChatOf(id);
    if (!chat) throw new HttpError(404, "desk runs no such session.");
    if (chats.same(folder, chats.runsIn(chat))) return { says: `This chat runs in ${folder} already.` };
    if ((await hosted.holds(id))?.tasks) throw new HttpError(409, "A task still runs in the background.");
    await chats.moveTo(chat, typed);
    if (await hosted.holds(id)) await hosted.send(id, fill(HANDED, { who: "bin/move", note: `This chat runs in ${folder} now.` }));
    return { says: `desk moves this chat into ${folder} once this turn ends, then resumes it there.` };
  });

  // A session asks to compact itself, as Claude Code gives it no way to run /compact (bin/compact, which prints says).
  // The host sends it as the turn ends, then a note that carries the session on, with no message of the user's. A short
  // context stays as it is.
  app.post("/api/sessions/:slug/compact", async (req: Req) => {
    const id = req.params.slug, focus = str(((req.body ?? {}) as Record<string, unknown>).focus).trim();
    if (!focus) throw new HttpError(422, "Say what the summary must keep: focus.");
    if (!(await hosted.holds(id))) throw new HttpError(404, "desk runs no such session.");
    const { tokens } = await hosted.context(id);
    if (tokens <= agents.OVER) return { says: `Not compacting: the context holds ${tokens} tokens, and under ${agents.OVER} it is not worth it. Carry on.` };
    await hosted.compact(id, focus, fill(HANDED, { who: "bin/compact", note: "The conversation was compacted." }));
    return { says: "desk compacts this chat once this turn ends, then resumes it. End the turn now." };
  });

  app.get("/api/sessions/:slug/step", async (req: Req) => ({ note: await harness.afterStep(req.params.slug) }));

  app.get("/api/sessions/:slug", async (req: Req) => {
    const chat = chats.agentChatOf(req.params.slug);
    if (!chat) throw new HttpError(404, "desk runs no such session.");
    return { chat: chat.id };
  });
  app.post("/api/sessions/:slug/say", async (req: Req) => {
    const id = req.params.slug, body = (req.body ?? {}) as Record<string, unknown>, message = str(body.message);
    const chat = chats.agentChatOf(id);
    if (!chat || chat.deleted) throw new HttpError(404, chat ? "The user deleted this chat." : "desk runs no such session.");
    if (!message.trim()) throw new HttpError(422, "message is required.");
    const tagged = transcript.PUSH.test(message) ? message : fill(HANDED, { who: chats.senderOf(str(body.from)), note: message.trim() });
    try {
      await agents.tell(id, tagged);
    } catch (error) {
      throw new HttpError(502, `The message did not reach the chat: ${(error as Error).message}`);
    }
    return { delivered: true };
  });

  async function following<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof follows.Refused) throw new HttpError(422, error.message);
      throw error;
    }
  }

  const followChat = (id: string) => {
    const chat = chats.agentChatOf(id);
    if (!chat || chat.deleted) throw new HttpError(404, chat ? "The user deleted this chat." : "desk runs no such session.");
  };

  const linkIn = (req: Req) => {
    const link = str(((req.body ?? {}) as Record<string, unknown>).link).trim();
    if (!link) throw new HttpError(422, "link is required.");
    return link;
  };

  app.get("/api/sessions/:slug/follows", async (req: Req) => {
    followChat(req.params.slug);
    const held = follows.of(req.params.slug);
    const line = (f: follows.Shown) => (f.waiting ? `${f.link}  (${f.waiting} waiting)` : f.link);
    return { follows: held, says: held.map(line).join("\n") || "This chat follows nothing." };
  });

  app.post("/api/sessions/:slug/follows", async (req: Req) => {
    followChat(req.params.slug);
    return { says: await following(() => follows.follow(req.params.slug, linkIn(req))) };
  });

  app.delete("/api/sessions/:slug/follows", async (req: Req) => ({ says: await following(() => follows.unfollow(linkIn(req))) }));

  app.get("/api/follows", async () => follows.all());

  // A web page can post a form to desk with no preflight, but not JSON.
  const jsonOnly = (req: FastifyRequest) => {
    if (!/^application\/json\b/.test(req.headers["content-type"] ?? "")) throw new HttpError(415, "Send JSON, as application/json.");
  };

  app.post("/api/news", async (req: Req) => {
    jsonOnly(req);
    const event = (req.body ?? {}) as unknown as follows.NewsEvent;
    if (typeof event.type !== "string" || (/^(github|jira)\./.test(event.type) && typeof event.id !== "string")) throw new HttpError(422, "Send one event, with its type and id.");
    await follows.news(event);
    return { ok: true };
  });

  app.post("/api/chats", async (req: Req) => {
    jsonOnly(req);
    const body = (req.body ?? {}) as Record<string, unknown>, message = str(body.message).trim();
    const typed = str(body.folder).trim(), folder = typed ? resolve(expand(typed)) : HOME;
    const name = str(body.agent).trim(), title = str(body.title).trim(), model = str(body.model).trim();
    if (!isDir(folder)) throw new HttpError(422, `No folder ${typed}.`);
    const agent = name ? roster.find(name) ?? (/^[\w.-]+$/.test(name) && existsSync(join(folder, ".claude", "agents", `${name}.md`)) ? { name, description: "" } : null) : null;
    if (name && !agent) throw new HttpError(422, `No agent ${name}.`);
    if (model && !MODEL.test(model)) throw new HttpError(422, "model is a model's name, such as sonnet or opus");
    if (body.check) return { ok: true };
    if (!message) throw new HttpError(422, "message is required.");
    const who = chats.senderOf(str(body.from)), pick = model ? { model } : {};
    const tagged = transcript.PUSH.test(message) ? message : fill(HANDED, { who, note: message });
    try {
      const chat = agent
        ? await chats.agentChat(agent, tagged, { from: who, cwd: folder, ...(title && { named: title }) }, pick)
        : await chats.start(tagged, title, folder, [], { from: who }, pick, title || message);
      return { chat: chat.id, session: chat.session };
    } catch (error) {
      throw new HttpError(502, (error as Error).message);
    }
  });

  app.post("/api/sessions/:slug/sudo", async (req: Req, reply) => {
    harness.mustBeOn("harness_sudo");
    const body = (req.body ?? {}) as Record<string, unknown>, name = str(body.name), folder = str(body.folder), argv = body.argv;
    const chat = chats.agentChatOf(req.params.slug);
    if (!chat) throw new HttpError(404, "desk runs no such session.");
    if (!Array.isArray(argv) || !argv.length || !argv.every((w) => typeof w === "string" && !w.includes("\0")) || !argv[0]) throw new HttpError(422, "argv is required: the command and its arguments, as a list.");
    if (!sudo.NAME.test(name) || !isDir(join(sudo.RUN, name))) throw new HttpError(422, "name is a folder desk sudo made.");
    if (!folder || !isDir(folder)) throw new HttpError(422, `No folder ${folder}.`);
    const lead = chat.lead && chats.exists(chat.lead) ? chats.load(chat.lead) : null;
    const { answer, drop } = sudo.ask((lead ?? chat).session, name, argv, folder, str(body.why), lead ? chat.teammate ?? "" : "", chat.session);
    reply.raw.on("close", drop);
    const said = await answer;
    if (said === "again" || said === "gone") throw new HttpError(503, "desk is restarting.");
    return { answer: said };
  });

  app.post("/api/sessions/:slug/teammates", async (req: Req) => {
    const id = req.params.slug, body = (req.body ?? {}) as Record<string, unknown>;
    const name = str(body.name).trim(), message = str(body.message).trim(), model = str(body.model).trim() || "sonnet", effort = str(body.effort).trim();
    const lead = chats.agentChatOf(id);
    if (!lead) throw new HttpError(404, "desk runs no such session.");
    if (!lead.issue || lead.lead) throw new HttpError(409, "Only a chat that works an issue, and is no teammate itself, starts teammates: file its issue first.");
    const problem = teammates.nameProblem(name);
    if (problem) throw new HttpError(422, problem);
    if (!message) throw new HttpError(422, "message is required: the teammate's brief.");
    if (!MODEL.test(model)) throw new HttpError(422, "model is a model's name, such as sonnet or opus");
    if (effort && !EFFORTS.includes(effort as Effort)) throw new HttpError(422, `effort is one of ${EFFORTS.join(", ")}.`);
    const typed = str(body.folder).trim(), folder = typed ? resolve(expand(typed)) : chats.runsIn(lead);
    if (!isDir(folder)) throw new HttpError(422, `No folder ${typed || folder}. Find one with GET /api/folders?q=<name>.`);
    try {
      const chat = await chats.addTeammate(lead, name, message, { model, ...(effort && { effort: effort as Effort }) }, folder);
      return { chat: chat.id, session: chat.session, name };
    } catch (error) {
      if (error instanceof chats.NameTaken) throw new HttpError(409, error.message);
      throw new HttpError(502, `The teammate did not start: ${(error as Error).message}`);
    }
  });

  app.post("/api/sessions/:slug/send", async (req: Req) => {
    const body = (req.body ?? {}) as Record<string, unknown>, to = str(body.to).trim(), message = str(body.message).trim();
    if (!to) throw new HttpError(422, "to is required: a teammate's name, or lead from a teammate.");
    if (!message) throw new HttpError(422, "message is required.");
    try {
      await teammates.send(req.params.slug, to, message);
    } catch (error) {
      if (error instanceof teammates.NoMate) throw new HttpError(404, error.message);
      throw new HttpError(502, `The message did not reach ${to}: ${(error as Error).message}`);
    }
    return { delivered: true };
  });

  app.delete("/api/sessions/:slug/teammates/:name", async (req: FastifyRequest<{ Params: { slug: string; name: string } }>) => {
    const lead = chats.agentChatOf(req.params.slug);
    if (!lead) throw new HttpError(404, "desk runs no such session.");
    const mate = chats.teammatesOf(lead.id).find((c) => c.teammate === req.params.name);
    if (!mate) throw new HttpError(404, `No teammate ${req.params.name}.`);
    await chats.stopTeammate(mate);
    return { stopped: true };
  });

  app.get("/api/agents", async () => roster.list().map(({ name, description }) => ({ name, description })));

  // A script's message for the user, through one of the user's agents, as bin/jobs sends its daily list: a new chat
  // with the agent, whose first reply passes it on, waits in the Inbox until the user reads it.
  app.post("/api/agents/:name/say", async (req: FastifyRequest<{ Params: { name: string } }>) => {
    const agent = roster.find(req.params.name);
    if (!agent) throw new HttpError(404, `No agent ${req.params.name} in ~/.claude/agents.`);
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.message).trim()) throw new HttpError(422, "message is required");
    try {
      const chat = await chats.push(agent, str(body.message), str(body.from));
      return { chat: chat.id, session: chat.session, url: `/inbox?i=${chat.id}` };
    } catch (error) {
      throw new HttpError(502, (error as Error).message);
    }
  });

  app.get("/api/settings", async () => settings.load());

  app.patch("/api/settings", async (req) => {
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(422, 'Send the settings to change as JSON, such as {"parent_auto_close": true}.');
    try {
      return await settings.set(body as Record<string, unknown>);
    } catch (error) {
      throw new HttpError(422, (error as Error).message);
    }
  });

  // Start the issue's session: the one it already has, told go as the user would in its chat, or a new one, on the issue.
  app.post("/api/issues/:slug/start", async (req: Req) => {
    const slug = req.params.slug, i = await loadIssue(slug);
    const had = chats.sessionOfIssue(slug);
    if (!(i.state === "backlog" || (i.state === "waiting" && !had) || (i.state === "running" && had)))
      throw new HttpError(409, `${slug} is ${i.state}; only a backlog issue, a waiting one with no session, or one in progress with a session, can start.`);
    try {
      if (had) await agents.go(i);
      else await agents.start(i);
    } catch (error) {
      if (error instanceof agents.TrustError)
        throw new HttpError(409, `Workspace not trusted. Tell the user to open /issue/${slug} and press Trust folder, then start again.`);
      throw new HttpError(502, `The session did not start: ${(error as Error).message}`);
    }
    i.state = "running";
    await store.save(i);
    return asJson(i);
  });

  // Hand work on to the issue's chat: a chat that finds work in another issue tells that issue's chat, rather than
  // working it itself ("each guy handles one thing and communicate and tell the others to handle the rest", the user,
  // 29 Oct). The issue's chat takes the message at once, or after its turn; an issue with no chat gets one, in its
  // folder, In progress. from is the chat handing it on, whose conversation the message points to.
  app.post("/api/issues/:slug/chat", async (req: Req) => {
    const slug = req.params.slug, i = await loadIssue(slug);
    const body = (req.body ?? {}) as Record<string, unknown>, message = str(body.message).trim(), from = str(body.from);
    if (!message) throw new HttpError(422, "message is required: what the issue's chat should know and do", [{ type: "missing", loc: ["body", "message"], msg: "Field required", input: req.body ?? null }]);
    if (!["backlog", "running", "waiting"].includes(i.state))
      throw new HttpError(409, `${slug} is ${i.state}; only an issue in the backlog, in progress or waiting takes work.`);
    const model = str(body.model).trim();
    if (model && !/^[\w.\[\]-]{1,80}$/.test(model)) throw new HttpError(422, "model is a model's name, such as sonnet or opus");
    const sender = from ? chats.found(from) : null; // by its id, or its session's, $CLAUDE_CODE_SESSION_ID
    if (from && !sender) throw new HttpError(404, `No such chat: ${from}`);
    if (sender?.issue === slug) throw new HttpError(409, `${from} works ${slug} itself: carry on there.`);
    if (!chats.ofIssue(slug) && (!i.folder || !isDir(agents.workdir(i))))
      throw new HttpError(422, "Set the issue's folder first (PATCH folder; find it with /api/folders?q=<name>).");
    let handed;
    try {
      handed = await chats.handOn(i, message, sender, model ? { model } : {});
    } catch (error) {
      throw new HttpError(502, `The message did not reach ${slug}'s chat: ${(error as Error).message}`);
    }
    if (handed.started && i.state === "backlog") {
      i.state = "running";
      await store.save(i);
    }
    return { chat: handed.chat.id, session: handed.chat.session, started: handed.started, url: `/issue/${slug}` };
  });

  app.get("/api/issues/:slug/chat", async (req: Req) => {
    const i = await loadIssue(req.params.slug), id = store.idOf(i), { before } = req.query;
    if (before !== undefined && !/^[1-9]\d*$/.test(before)) throw new HttpError(422, "before is the number of a turn, such as 41.");
    const session = chats.sessionOfIssue(i.slug);
    if (!session) throw new HttpError(404, `${id} has no chat.`);
    const path = transcript.pathOf(session);
    if (!path) throw new HttpError(404, `The transcript of ${id}’s chat is gone.`);
    const all = await conversation.exchangesIn(path);
    return { id, title: i.title, chat: session, ...conversation.latest(all, Number(before ?? Infinity)) };
  });

  app.get("/api/issues/:slug/comments", async (req: Req) => ({ threads: await issuecomments.list(req.params.slug) }));
  app.post("/api/issues/:slug/comments/:thread", async (req: FastifyRequest<{ Params: { slug: string; thread: string } }>) =>
    issuecomments.answer(req.params.slug, req.params.thread, (req.body ?? {}) as Record<string, unknown>));

  const moved = (slug: string) => {
    throw new HttpError(410, `A test desk is a session's since 12 Dec, from the folder it works in: curl -s -X POST http://127.0.0.1:${PORT}/api/sessions/$CLAUDE_CODE_SESSION_ID/test --json '{"folder": "<the folder you work in>"}', and DELETE the same address to give it back (${slug}).`);
  };
  app.post("/api/issues/:slug/test", async (req: Req) => moved(req.params.slug));
  app.delete("/api/issues/:slug/test", async (req: Req) => moved(req.params.slug));

  app.post("/api/sessions/:slug/test", async (req: Req) => {
    const id = req.params.slug, typed = str(((req.body ?? {}) as Record<string, unknown>).folder).trim();
    const chat = chats.agentChatOf(id);
    if (!chat) throw new HttpError(404, "desk runs no such session.");
    const folder = typed ? resolve(expand(typed)) : chats.runsIn(chat);
    if (!isDir(folder)) throw new HttpError(422, `No folder ${typed || folder}.`);
    try {
      return await testdesks.ask(id, folder);
    } catch (error) {
      if (error instanceof testdesks.Refused) throw new HttpError(409, error.message);
      throw error;
    }
  });

  app.delete("/api/sessions/:slug/test", async (req: Req) => ({ message: await testdesks.release(req.params.slug) }));

  // A package added, changed or removed in the issue's worktree: composer runs in its stack's container and writes only
  // composer.json and composer.lock there (packages.ts).
  app.post("/api/issues/:slug/packages", async (req: Req) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.worktree !== "string" || !body.worktree) throw new HttpError(400, 'Name the worktree: {"worktree": "<its folder>", "command": "require", "packages": ["vendor/name:^1.0"]}.');
    await loadIssue(req.params.slug);
    try {
      return { output: await packages.change(body.worktree, body.command, body.packages) };
    } catch (error) {
      if (error instanceof packages.Refused) throw new HttpError(409, error.message);
      throw error;
    }
  });

  app.post("/api/held/wake", async () => ({ woken: await held.wake() }));
}
