import { ease } from "../sessions/glide";

export const chatHere = () =>
  (document.activeElement?.closest(".session-view")?.querySelector<HTMLElement>(".dock-scroll") ?? document.querySelector<HTMLElement>(".chat-center .dock .dock-scroll, .harness .dock-scroll"));
export const chatView = () => chatHere() ?? document.querySelector<HTMLElement>(".chat-open .dock-scroll");

export function halfPage(by: 1 | -1) {
  const view = chatHere();
  if (view) ease(view, (by * view.clientHeight) / 2, 200);
  return Boolean(view);
}
