// A page's WebSocket to one session:
//
//     {"type": "hello", "messages": [<SessionMessage>, ...], "working": false, "runs": {...}}   first: the transcript so far
//     {"type": "message", "message": <SDKMessage>}                                 then each SDK message as it comes
//     {"type": "working", "working": true}                                         a turn began or ended
//     {"type": "runs", "runs": {...}}                                              the model or effort changed
//
// The page sends {"type": "send", "text": "…", "images": [{media_type, data}], "files": [{name, data}]} (the last two
// optional, data in base64), {"type": "interrupt"} and {"type": "pick", "model": "opus", "effort": "high"} (either one),
// to which it answers every page with {"type": "runs", "runs": {model, name, effort}}.
import type { WebSocket } from "ws";
import type { Upload } from "../uploads.ts";
import * as session from "./session.ts";

export async function connect(ws: WebSocket, id: string) {
  // Events that come while the transcript is read wait, so the page gets them after hello.
  let waiting: session.Event[] | null = [];
  const unwatch = session.watch(id, (event) => (waiting ? waiting.push(event) : ws.send(JSON.stringify(event))));
  ws.on("close", unwatch);
  ws.on("message", (data) => {
    const m = JSON.parse(String(data)) as { type: string; text?: string; images?: session.Image[]; files?: Upload[]; model?: string; effort?: session.Pick["effort"] };
    if (m.type === "send" && (m.text?.trim() || m.images?.length || m.files?.length)) void session.send(id, m.text ?? "", m.images, m.files);
    if (m.type === "interrupt") void session.interrupt(id);
    if (m.type === "pick" && (m.model || m.effort)) void session.pick(id, { model: m.model, effort: m.effort });
  });
  ws.send(JSON.stringify({ type: "hello", messages: await session.history(id), working: await session.working(id), runs: await session.runs(id) }));
  for (const event of waiting) ws.send(JSON.stringify(event));
  waiting = null;
}
