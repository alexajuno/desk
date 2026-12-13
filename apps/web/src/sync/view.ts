import { go, ported } from "../app/nav";

let socket: WebSocket | null = null;
let usedAt: number | null = document.hasFocus() ? Date.now() : null;
let toldAt = 0;

function tell() {
  if (socket?.readyState !== WebSocket.OPEN) return;
  toldAt = Date.now();
  socket.send(JSON.stringify({ type: "used", ago: usedAt === null ? null : toldAt - usedAt }));
}

function used(event: Event) {
  if (document.visibilityState !== "visible") return;
  usedAt = Date.now();
  const typing = event.type === "pointerdown" || event.type === "keydown";
  if (!typing || usedAt - toldAt > 5000) tell();
}

for (const type of ["focus", "pointerdown", "keydown"]) window.addEventListener(type, used);
document.addEventListener("visibilitychange", used);

export function attach(to: WebSocket) {
  socket = to;
  tell();
}

export function take(id: number, path: string) {
  const ok = ported(path);
  socket?.send(JSON.stringify({ type: "viewed", id, ok, title: document.title }));
  if (ok) setTimeout(() => go(path), 300);
}
