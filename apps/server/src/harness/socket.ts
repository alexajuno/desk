// A page's WebSocket to one session:
//
//     {"type": "hello", "messages": [<SessionMessage>, ...], "working": false}   first: the transcript so far
//     {"type": "message", "message": <SDKMessage>}                                 then each SDK message as it comes
//     {"type": "working", "working": true}                                         a turn began or ended
//
// The page sends {"type": "send", "text": "…", "images": [{media_type, data}], "files": [{name, data}]} (the last two
// optional, data in base64) and {"type": "interrupt"}.
import type { WebSocket } from "ws";
import type { Upload } from "../uploads.ts";
import * as session from "./session.ts";

export async function connect(ws: WebSocket, id: string) {
  // Events that come while the transcript is read wait, so the page gets them after hello.
  let waiting: session.Event[] | null = [];
  const unwatch = session.watch(id, (event) => (waiting ? waiting.push(event) : ws.send(JSON.stringify(event))));
  ws.on("close", unwatch);
  ws.on("message", (data) => {
    const m = JSON.parse(String(data)) as { type: string; text?: string; images?: session.Image[]; files?: Upload[] };
    if (m.type === "send" && (m.text?.trim() || m.images?.length || m.files?.length)) void session.send(id, m.text ?? "", m.images, m.files);
    if (m.type === "interrupt") void session.interrupt(id);
  });
  ws.send(JSON.stringify({ type: "hello", messages: await session.history(id), working: await session.working(id) }));
  for (const event of waiting) ws.send(JSON.stringify(event));
  waiting = null;
}
