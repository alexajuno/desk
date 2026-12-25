import { phone } from "../lib/phone";

const layers: (() => void)[] = [];
let stepped: (() => void) | null = null;

const depthOf = (state: unknown) => (state as { layer?: number } | null)?.layer ?? 0;

if (depthOf(history.state)) history.replaceState({ ...history.state, layer: undefined }, "");

addEventListener("popstate", (e) => {
  const depth = depthOf(e.state), then = stepped;
  if (!then && !layers.length && !depth) return;
  e.stopImmediatePropagation();
  stepped = null;
  if (then) return then();
  while (layers.length > depth) layers.pop()!();
}, { capture: true });

export function coverPage(close: () => void) {
  if (!phone.matches) return;
  layers.push(close);
  history.pushState({ ...history.state, layer: layers.length }, "");
}

export function uncover(to: number, then: () => void = () => {}) {
  const steps = layers.length - to, there = depthOf(history.state) === layers.length;
  if (steps <= 0) return then();
  layers.length = to;
  if (!there) return then();
  stepped = then;
  history.go(-steps);
}
