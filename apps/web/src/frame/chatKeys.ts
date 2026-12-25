import { ease, glide, LINE } from "../sessions/glide";

export const chatHere = () =>
  (document.activeElement?.closest(".session-view")?.querySelector<HTMLElement>(".dock-scroll") ?? document.querySelector<HTMLElement>(".chat-center .dock .dock-scroll, .harness .dock-scroll"));
export const chatView = () => chatHere() ?? document.querySelector<HTMLElement>(".chat-open .dock-scroll");

export function halfPage(by: 1 | -1) {
  const view = chatHere();
  if (view) ease(view, (by * view.clientHeight) / 2, 200);
  return Boolean(view);
}

export function scrollChat(e: KeyboardEvent) {
  const chat = chatHere(), key = e.key.toLowerCase(), down = key === "j" || e.key === "ArrowDown";
  if (!chat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
  if (key === "u" || key === "d") return halfPage(key === "d" ? 1 : -1);
  if (!down && key !== "k" && e.key !== "ArrowUp") return false;
  if (e.repeat) glide(chat, down ? 1 : -1, key);
  else ease(chat, down ? LINE : -LINE, 100);
  return true;
}
