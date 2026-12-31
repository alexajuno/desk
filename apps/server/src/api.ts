// rein's JSON API, for any Claude Code session and the user's scripts (ported from rein/api.py; the rein skill,
// skills/rein, documents it for them).
//
//     POST   /api/sessions/<id>/move            the session's own move into another folder, {"folder": ...} (bin/move)
//     POST   /api/sessions/<id>/compact         the session's own compaction, {"focus": ...}, as its turn ends (bin/compact)
//     GET    /api/sessions/<id>                 the rein chat whose session this is, 404 when none
//     POST   /api/sessions/<id>/say             a message into that chat, running or rested: message, from (rein say)
//     GET    /api/sessions/<id>/follows         the links the chat follows (follows.ts; rein follow)
//     POST   /api/sessions/<id>/follows         follow one, taking it from the chat that had it: link
//     DELETE /api/sessions/<id>/follows         stop following one: link
//     GET    /api/follows                       every follow
//     POST   /api/chats                         a script's new chat on {message, agent?, title?, folder?, model?, from?}; check
//                                               only says whether it could start (rein chat)
//     POST   /api/news                          one event of broker's, as JSON (rein news)
//     GET    /api/sessions/<id>/comments        the threads on its diff lines, each with its comments (comments.ts)
//     POST   /api/sessions/<id>/comments/<thread>   the session's answer on a thread: body, and resolve with fixed_in once
//                                                  a commit fixed it
//     POST   /api/sessions/<id>/test    a test copy for its folder, {"folder": ...}: its address (testcopies.ts); 8790
//                                       keeps running main
//     DELETE /api/sessions/<id>/test    give it back
//     GET    /api/agents                the user's own agents, whom a chat can be with (roster.ts)
//     POST   /api/agents/<name>/say     a script's message for the user: message, from; a new chat with the agent passes it on,
//                                        or, from "<role> · <subject>", that agent's chat on the subject
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import * as agents from "./agents.ts";
import * as chats from "./chats.ts";
import * as comments from "./comments.ts";
import * as follows from "./follows.ts";
import * as harness from "./harness.ts";
import * as held from "./held.ts";
import * as hosted from "./hosted.ts";
import { EFFORTS, type Effort, HOME } from "./config.ts";
import { HttpError } from "./pages.ts";
import { fill, HANDED } from "./prompts.ts";
import * as roster from "./roster.ts";
import * as teammates from "./teammates.ts";
import * as testcopies from "./testcopies.ts";
import * as transcript from "./transcript.ts";

const expand = (path: string) => (path.startsWith("~") ? join(HOME, path.slice(1)) : path);
const isDir = (path: string) => existsSync(path) && statSync(path).isDirectory();

type Req = FastifyRequest<{ Params: { slug: string }; Querystring: Record<string, string> }>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

const MODEL = /^[\w.\[\]-]{1,80}$/;

export function routes(app: FastifyInstance) {

  // The threads on a session's diff lines, and its answer on one, which shows under the user's comment in Changes and in
  // the chat where the call was made (comments.ts).
  app.get("/api/sessions/:slug/comments", async (req: FastifyRequest<{ Params: { slug: string } }>) => comments.list(req.params.slug));
  app.post("/api/sessions/:slug/comments/:thread", async (req: FastifyRequest<{ Params: { slug: string; thread: string } }>) =>
    comments.answer(req.params.slug, req.params.thread, (req.body ?? {}) as Record<string, unknown>));

  // A session asks to move into another folder, so that Claude Code loads what it loads from there (bin/move, which prints
  // says). The note waits in the host while the turn ends, then starts the session in the folder, with no message of the
  // user's.
  app.post("/api/sessions/:slug/move", async (req: Req) => {
    const id = req.params.slug, typed = str(((req.body ?? {}) as Record<string, unknown>).folder).trim();
    const folder = resolve(expand(typed));
    if (!typed || !isDir(folder)) throw new HttpError(422, `No folder ${typed}. Find one with GET /api/folders?q=<name>.`);
    const chat = chats.agentChatOf(id);
    if (!chat) throw new HttpError(404, "rein runs no such session.");
    if (chats.same(folder, chats.runsIn(chat))) return { says: `This chat runs in ${folder} already.` };
    if ((await hosted.holds(id))?.tasks) throw new HttpError(409, "A task still runs in the background.");
    await chats.moveTo(chat, typed);
    if (await hosted.holds(id)) await hosted.send(id, fill(HANDED, { who: "bin/move", note: `This chat runs in ${folder} now.` }));
    return { says: `rein moves this chat into ${folder} once this turn ends, then resumes it there.` };
  });

  // A session asks to compact itself, as Claude Code gives it no way to run /compact (bin/compact, which prints says).
  // The host sends it as the turn ends, then a note that carries the session on, with no message of the user's. A short
  // context stays as it is.
  app.post("/api/sessions/:slug/compact", async (req: Req) => {
    const id = req.params.slug, focus = str(((req.body ?? {}) as Record<string, unknown>).focus).trim();
    if (!focus) throw new HttpError(422, "Say what the summary must keep: focus.");
    if (!(await hosted.holds(id))) throw new HttpError(404, "rein runs no such session.");
    const { tokens } = await hosted.context(id);
    if (tokens <= agents.OVER) return { says: `Not compacting: the context holds ${tokens} tokens, and under ${agents.OVER} it is not worth it. Carry on.` };
    const note = (text: string) => fill(HANDED, { who: "bin/compact", note: text });
    await hosted.compact(id, focus, note("The conversation was compacted."), note("The conversation was not compacted: {why}"));
    return { says: "rein compacts this chat once this turn ends, then resumes it. End the turn now." };
  });

  app.post("/api/sessions/:slug/waiting", async (req: Req) => {
    const chat = chats.agentChatOf(req.params.slug);
    if (!chat) throw new HttpError(404, "rein runs no such session.");
    const on = str(((req.body ?? {}) as Record<string, unknown>).on).replace(/\s+/g, " ").trim().slice(0, 200);
    if (!on) throw new HttpError(422, "Say what the chat waits on: on.");
    return { waiting: await chats.wait(chat.id, on) };
  });

  app.get("/api/sessions/:slug/step", async (req: Req) => ({ note: await harness.afterStep(req.params.slug) }));

  app.get("/api/sessions/:slug", async (req: Req) => {
    const chat = chats.agentChatOf(req.params.slug);
    if (!chat) throw new HttpError(404, "rein runs no such session.");
    return { chat: chat.id };
  });
  app.post("/api/sessions/:slug/say", async (req: Req) => {
    const id = req.params.slug, body = (req.body ?? {}) as Record<string, unknown>, message = str(body.message);
    const chat = chats.agentChatOf(id);
    if (!chat || chat.deleted) throw new HttpError(404, chat ? "The user deleted this chat." : "rein runs no such session.");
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
    if (!chat || chat.deleted) throw new HttpError(404, chat ? "The user deleted this chat." : "rein runs no such session.");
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

  // A web page can post a form to rein with no preflight, but not JSON.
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

  app.post("/api/sessions/:slug/teammates", async (req: Req) => {
    const id = req.params.slug, body = (req.body ?? {}) as Record<string, unknown>;
    const name = str(body.name).trim(), message = str(body.message).trim(), model = str(body.model).trim() || "sonnet", effort = str(body.effort).trim();
    const lead = chats.agentChatOf(id);
    if (!lead) throw new HttpError(404, "rein runs no such session.");
    if (lead.lead) throw new HttpError(409, "A teammate starts no teammates: ask the lead.");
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
    if (!lead) throw new HttpError(404, "rein runs no such session.");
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

  app.post("/api/sessions/:slug/test", async (req: Req) => {
    const id = req.params.slug, typed = str(((req.body ?? {}) as Record<string, unknown>).folder).trim();
    const chat = chats.agentChatOf(id);
    if (!chat) throw new HttpError(404, "rein runs no such session.");
    const folder = typed ? resolve(expand(typed)) : chats.runsIn(chat);
    if (!isDir(folder)) throw new HttpError(422, `No folder ${typed || folder}.`);
    try {
      return await testcopies.ask(id, folder);
    } catch (error) {
      if (error instanceof testcopies.Refused) throw new HttpError(409, error.message);
      throw error;
    }
  });

  app.delete("/api/sessions/:slug/test", async (req: Req) => ({ message: await testcopies.release(req.params.slug) }));

  app.post("/api/held/wake", async () => ({ woken: await held.wake() }));
}
