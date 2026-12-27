import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import { join } from "node:path";
import type { WebSocket } from "ws";

export type Started = { id: string; message: string; cwd: string };

export async function fakeHost(home: string, port: string) {
  const turns = await import("../src/turns.ts"), version = (await import("../src/hosted.ts")).version();
  const held = new Map<string, boolean>();
  const socket = Object.assign(new EventEmitter(), { OPEN: 1, readyState: 1 });
  const say = (id: string, working: boolean) => {
    held.set(id, working);
    const now = Date.now();
    socket.emit("message", JSON.stringify({ type: "session", id, open: true, working, prompted: 1, replied: working ? null : now, ended: working ? null : now, tasks: 0 }));
  };
  // A session whose last turn ended at `ended` (ms) and which no process holds.
  const rested = (id: string, ended: number) =>
    socket.emit("message", JSON.stringify({ type: "session", id, open: false, working: false, prompted: 1, replied: ended, ended, tasks: 0 }));
  const host = { started: [] as Started[], sent: [] as { id: string; content: string }[], say, rested, tokens: 0, failing: false, close: () => {} };
  const server = createServer((req, res) => {
    let text = "";
    req.on("data", (c) => (text += c)).on("end", () => {
      const answer = (body: unknown, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
      if (req.url === "/version") return answer({ version });
      if (req.url === "/sessions" && req.method === "GET") return answer([...held].map(([id, working]) => ({ id, cwd: home, working, since: 0, tasks: 0, watchers: 0 })));
      if (req.url === "/sessions") {
        if (host.failing) return answer({ message: "no host" }, 500);
        const o = JSON.parse(text) as Started;
        host.started.push(o);
        say(o.id, true);
        return answer({ id: o.id });
      }
      const sent = /^\/sessions\/([^/]+)\/send$/.exec(req.url ?? "");
      if (sent) host.sent.push({ id: sent[1], content: (JSON.parse(text) as { content: string }).content });
      if (req.url?.endsWith("/context")) return answer({ tokens: host.tokens, max: 200_000, percent: 0, parts: [], buffer: 0 });
      answer({});
    });
  });
  await new Promise<void>((done) => server.listen(join(home, `desk-host-${port}-${version}.sock`), done));
  turns.connect(socket as unknown as WebSocket);
  socket.emit("message", JSON.stringify({ type: "hello", version, sessions: [] }));
  await new Promise((done) => setTimeout(done, 50));
  host.close = () => {
    server.close();
    server.closeAllConnections();
  };
  return host;
}
