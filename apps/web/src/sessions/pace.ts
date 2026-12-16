// How a reply shows as it streams, copied from claude.ai's page code. Its words come in bursts, and shown as they came
// the reply jumps a chunk at a time. claude.ai hides the bursts in three ways, and so does this:
//   - useEvenPace lets out what has come at an even pace.
//   - useFadeIn fades in each piece as it shows, so a piece never pops in.
//   - The reply rises into place as it starts (dock.css, reply-rise).
// When a block ends, claude.ai shows the rest of it at once, and that last piece fades in like the others. Here a block
// ends when it lands in the transcript, and its landed Reply is drawn anew, so `fresh` carries the pieces still fading
// over from the streaming one.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

const still = matchMedia("(prefers-reduced-motion: reduce)");

// --- The even pace ------------------------------------------------------------------------------------------------

// Each frame picks how much to show by weighing two pulls. One keeps the pace near the pace kept so far (PACE_HOLD,
// and SPEED_WEIGHT for how hard it pulls). The other keeps it between what has come and what had come a while ago
// (least), and pulls hardest near either edge, so it never shows what has not come and never falls far behind.
const PACE_HOLD = 0.99, SPEED_WEIGHT = 1e-5;

export function useEvenPace(text: string, on: boolean): string {
  const [shown, setShown] = useState(text.length);
  // Seconds since the reply showed, and how many characters had come by then. A reply already part way when the chat
  // opens shows what it has at once.
  const came = useRef<[number, number][]>([[-Infinity, 0], [0, text.length]]);
  const born = useRef(performance.now());
  useEffect(() => {
    came.current.push([(performance.now() - born.current) / 1000, text.length]);
  }, [text.length]);
  useEffect(() => {
    if (!on || still.matches) return;
    let x = came.current.at(-1)![1], speed = 100, at = 0, frame = 0;
    const step = (now: number) => {
      const t = (now - born.current) / 1000, dt = Math.max(t - at, 1e-6);
      const most = came.current.at(-1)![1];
      const least = cameBy(came.current, 0.9 * t - 0.3);
      const pull = (e: number) => ((2 * SPEED_WEIGHT) / dt) * ((e - x) / dt - speed) - 1 / (e - least) + 1 / (most - e);
      const next = bisect(pull, least, most);
      speed = PACE_HOLD * speed + (1 - PACE_HOLD) * ((next - x) / dt);
      x = Math.max(next, x);
      at = t;
      setShown(Math.floor(x));
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [on]);
  return on && !still.matches ? text.slice(0, shown) : text;
}

function cameBy(came: [number, number][], moment: number) {
  for (let k = came.length - 1; k >= 0; k--) if (came[k][0] < moment) return came[k][1];
  return 0;
}

// Where a rising function crosses zero between lo and hi, by halving.
function bisect(f: (x: number) => number, lo: number, hi: number) {
  if (lo >= hi) return lo;
  let below = f(lo);
  while (below < -0.01) {
    const mid = (lo + hi) / 2;
    if (!(mid > lo && mid < hi)) break;
    const y = f(mid);
    if (y <= 0) [lo, below] = [mid, y];
    else hi = mid;
  }
  return lo;
}

// --- The fade -----------------------------------------------------------------------------------------------------

// claude.ai's: a piece goes from clear to whole over FADE ms, in FADE_STEPS steps rather than smoothly.
const FADE = 400, FADE_STEPS = 12;

// A reply's pieces still fading: where each ends in its text on screen, and when it showed. By the reply's message id,
// for its landed Reply to take over.
type Pieces = [number, number][];
const fresh = new Map<string, Pieces>();

// Fades in what the last draw added to el. Markdown draws the whole reply again each time, so a piece still fading is
// wrapped again too, its fade set to carry on where it was.
export function useFadeIn(el: RefObject<HTMLElement | null>, html: string, msg: string | undefined, streaming: boolean) {
  const pieces = useRef<Pieces | null>(null);
  const tallest = useRef(0);
  useLayoutEffect(() => {
    const root = el.current;
    if (!root || !msg || still.matches) return;
    pieces.current ??= fresh.get(msg) ?? (streaming ? [[root.textContent!.length, -Infinity]] : null);
    const list = pieces.current;
    if (!list) return;
    fresh.set(msg, list);
    const now = performance.now(), length = root.textContent!.length;
    if (length > list.at(-1)![0]) list.push([length, now]);
    while (list.length > 1 && now - list[1][1] > FADE) list.shift();
    if (list.length > 1) wrap(root, list, now);
    else if (!streaming) fresh.delete(msg);
    // The reply never shrinks as it streams, which a half-drawn list or table would else make it do for a frame.
    if (streaming) {
      tallest.current = Math.max(tallest.current, root.offsetHeight);
      root.style.minHeight = `${tallest.current}px`;
    }
  }, [html]); // eslint-disable-line react-hooks/exhaustive-deps
  // A landed reply's last pieces finish fading with no draw to clear them.
  useEffect(() => {
    if (streaming || !msg || !pieces.current) return;
    const t = setTimeout(() => fresh.delete(msg), FADE);
    return () => clearTimeout(t);
  }, [streaming, msg]);
}

// Wraps each piece younger than FADE in a span that fades, its fade started when the piece first showed.
function wrap(root: HTMLElement, list: Pieces, now: number) {
  const texts: [Text, number][] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let at = 0; walk.nextNode(); ) {
    const node = walk.currentNode as Text;
    texts.push([node, at]);
    at += node.length;
  }
  for (const [node, at] of texts) {
    if (node.parentNode === root && !node.data.trim()) continue;
    // From the node's end back, so that what is left of it keeps its place in the text.
    for (let k = list.length - 1; k >= 1; k--) {
      const from = Math.max(list[k - 1][0], at), to = Math.min(list[k][0], at + node.length);
      if (from >= to) continue;
      if (to - at < node.length) node.splitText(to - at);
      const piece = from > at ? node.splitText(from - at) : node;
      const span = document.createElement("span");
      span.style.animation = `reply-piece-in ${FADE}ms steps(${FADE_STEPS}, jump-start) ${-(now - list[k][1])}ms backwards`;
      piece.replaceWith(span);
      span.append(piece);
      if (piece === node) break;
    }
  }
}
