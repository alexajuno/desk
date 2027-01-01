// The screenshot viewer, as desk.js's: click to open full screen, wheel to zoom, drag to move,
// double-click to fit, Esc to close (the shortcuts close it). V opens the picture on screen, and ← and →, or vim's h and
// l, walk every one in the chat or page it sits in, as Telegram's viewer walks a chat's media, round from the last to
// the first; Esc leaves the chat at the last one seen (27 Oct: "i like the v and arrows"; "vim motion h/l for moving
// between artifacts in v view?"). It names no keys, only the counter, "2 / 5" (the user, 4 Dec: "removing the
// instructions on how to interact in that mode and keep the counter, and allowing to loop back from n/n to 1/n").
import * as stylex from "@stylexjs/stylex";
import { media } from "luic/media.stylex";
import { cls } from "./sx";
import { color, motion, radius, type } from "luic/tokens.stylex";

export type Picture = { src: string; el?: HTMLImageElement; find?: () => HTMLElement | null; reveal?: () => void };

export const walks = new WeakMap<Element, () => Picture[]>();

let viewer: HTMLDivElement | null = null;
let walk: Picture[] = [], at = 0, step: ((by: number) => void) | null = null;

export const viewerOpen = () => viewer !== null;

const PICTURES = ".body img, .reply-shots img, .you-shots img";
const isPicture = (el: Element) => !el.closest("a");

// GLYPH.close (icons.tsx), as markup, since the viewer is built outside React.
const CROSS = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>';

export const picturesUnder = (home: ParentNode) =>
  [...home.querySelectorAll<HTMLImageElement>(PICTURES)].filter((el) => isPicture(el) && el.checkVisibility());

export const asPicture = (el: HTMLImageElement): Picture => ({ src: el.currentSrc || el.src, el });

// The pictures a picture walks with: those of its chat, or of the page it is on, that show now (not under a folded
// Details).
function walkWith(picture: Element): Picture[] {
  const view = picture.closest(".dock-scroll"), chat = view ? walks.get(view)?.() : undefined;
  if (chat?.some((p) => p.el === picture)) return chat;
  return picturesUnder(picture.closest(".convo, .scroll") ?? document.body).map(asPicture);
}

// The picture clicked: open it, to walk its chat's or page's from there.
export function openPicture(target: Element): boolean {
  const picture = target.closest<HTMLImageElement>(PICTURES);
  if (!picture || !isPicture(picture)) return false;
  open(walkWith(picture), picture);
  return true;
}

// V: the picture nearest the middle of the chat in the middle, or of the page, as you see it. False when there is none.
export function openNearest(): boolean {
  // The chat in the middle, on whichever view, else the page.
  const view = document.querySelector(".chat-center .dock .dock-scroll, .harness .dock-scroll") ?? document.querySelector(".panel .scroll");
  if (!view) return false;
  const pictures = picturesUnder(view);
  if (!pictures.length) return false;
  const box = view.getBoundingClientRect(), middle = (box.top + box.bottom) / 2;
  const off = (el: Element) => { const r = el.getBoundingClientRect(); return Math.abs((r.top + r.bottom) / 2 - middle); };
  const nearest = pictures.reduce((a, b) => (off(b) < off(a) ? b : a));
  open(walkWith(nearest), nearest);
  return true;
}

// ← and →, or h and l: the previous or next picture, round from the last to the first and back.
export const stepViewer = (by: number) => step?.(by);

type Sheet = { of: Picture; el: HTMLDivElement; img: HTMLImageElement; x: number; y: number; scale: number; fitted: number };

const GAP = 16;
const FLICK_PX_PER_MS = 0.4;

const inTranscript = (src: string) => /^\/api\/live\/[^/]+\/(?:image|shot)\//.test(src);
const mayBeGone = (p: Picture) => !p.el && !inTranscript(p.src) && new URL(p.src, location.href).origin === location.origin;

function open(pictures: Picture[], picture: HTMLImageElement) {
  walk = pictures.some((p) => p.el === picture) ? pictures : [asPicture(picture)];
  at = walk.findIndex((p) => p.el === picture);
  const v = viewer = document.createElement("div");
  v.className = `viewer ${cls(vs.viewer)}`;
  // × closes it where no Esc key is, on a phone (27 Oct: "on phone there is no way to escape the view?").
  v.innerHTML = `<div class="viewer-help ${cls(vs.help)}"></div>
    <button class="viewer-close ${cls(vs.close)}" type="button" title="Close  Esc" aria-label="Close">${CROSS}</button>`;
  const help = v.querySelector(".viewer-help") as HTMLDivElement;
  const close = v.querySelector(".viewer-close") as HTMLButtonElement;
  close.addEventListener("pointerdown", (e) => e.stopPropagation());
  close.addEventListener("click", () => closeViewer());
  v.tabIndex = -1;
  document.body.append(v);
  v.focus();
  history.pushState({ ...history.state, viewer: true }, "");

  let now: Sheet, before: Sheet | null = null, after: Sheet | null = null, slid = 0;
  const sheets = () => [before, now, after].filter((s) => s !== null);
  const place = () => {
    for (const s of sheets()) {
      const side = s === before ? -1 : s === after ? 1 : 0;
      s.el.style.transform = `translate(${s.x + slid + side * (innerWidth + GAP)}px, ${s.y}px) scale(${s.scale})`;
    }
  };
  const fit = (s: Sheet) => {
    const w = s.img.naturalWidth, h = s.img.naturalHeight;
    if (!w) return;
    s.scale = s.fitted = Math.min((innerWidth - 80) / w, (innerHeight - 80) / h);
    s.x = (innerWidth - w * s.scale) / 2;
    s.y = (innerHeight - h * s.scale) / 2;
  };
  const draw = (by: number): Sheet => {
    const of = walk[(at + by + walk.length) % walk.length]!;
    const el = document.createElement("div"), img = document.createElement("img");
    const s: Sheet = { of, el, img, x: 0, y: 0, scale: 0, fitted: 0 };
    el.className = cls(vs.stage);
    img.className = cls(vs.picture);
    img.addEventListener("load", () => { fit(s); place(); });
    img.addEventListener("error", () => { gone.add(of); tidy(); });
    img.src = of.src;
    el.append(img);
    v.prepend(el);
    if (img.complete) fit(s);
    return s;
  };
  const beside = () => {
    const many = walk.length > 1;
    help.textContent = many ? `${at + 1} / ${walk.length}` : "";
    help.className = `viewer-help ${cls(vs.help, !many && vs.gone)}`;
    const again = (s: Sheet | null, by: number) => {
      if (many && s && s.of === walk[(at + by + walk.length) % walk.length]) { fit(s); return s; }
      s?.el.remove();
      return many ? draw(by) : null;
    };
    before = again(before, -1);
    after = again(after, 1);
    place();
  };
  const turned = (by: number) => {
    slid = 0;
    (by > 0 ? before : after)?.el.remove();
    [before, now, after] = by > 0 ? [now, after!, null] : [null, before!, now];
    beside();
  };
  const count = (by: number) => { at = (at + by + walk.length) % walk.length; };

  let landed: (() => void) | null = null;
  const glide = (then: () => void) => {
    const end = landed = () => {
      landed = null;
      for (const s of sheets()) s.el.className = cls(vs.stage);
      then();
      tidy();
    };
    for (const s of sheets()) s.el.className = cls(vs.stage, vs.gliding);
    place();
    void Promise.all(sheets().flatMap((s) => s.el.getAnimations().map((a) => a.finished))).then(() => { if (landed === end) end(); }, () => undefined);
  };
  step = (by) => {
    landed?.();
    if (walk.length < 2) return;
    count(by);
    turned(by);
  };

  const gone = new Set<Picture>();
  const tidy = () => {
    if (!gone.size || landed || fingers.size || !v.isConnected) return;
    const here = walk[at]!;
    walk = walk.filter((p) => p === here || !gone.has(p));
    at = walk.indexOf(here);
    beside();
  };
  void Promise.all(walk.filter(mayBeGone).map(async (p) => {
    const res = await fetch(p.src, { method: "HEAD" }).catch(() => null);
    if (res && !res.ok) gone.add(p);
  })).then(() => tidy());

  const zoomed = () => now.scale > now.fitted * 1.01;
  const hold = () => {
    const within = (to: number, size: number, room: number) => (size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, to)));
    now.x = within(now.x, now.img.naturalWidth * now.scale, innerWidth);
    now.y = within(now.y, now.img.naturalHeight * now.scale, innerHeight);
  };
  const zoom = (k: number, from: { x: number; y: number }, to = from) => {
    now.x = to.x - (from.x - now.x) * k;
    now.y = to.y - (from.y - now.y) * k;
    now.scale *= k;
  };

  const fingers = new Map<number, { x: number; y: number }>();
  let since = 0, pinched = false;
  const touch = (e: PointerEvent) => {
    landed?.();
    v.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 1) { since = e.timeStamp; return; }
    pinched = true;
    slid = 0;
    place();
  };
  const follow = (e: PointerEvent, was: { x: number; y: number }) => {
    const is = { x: e.clientX, y: e.clientY }, other = [...fingers.values()].find((f) => f !== was);
    if (other) {
      const apart = (f: typeof is) => Math.max(1, Math.hypot(f.x - other.x, f.y - other.y));
      const middle = (f: typeof is) => ({ x: (f.x + other.x) / 2, y: (f.y + other.y) / 2 });
      zoom(apart(is) / apart(was), middle(was), middle(is));
    } else if (zoomed()) {
      now.x += is.x - was.x;
      now.y += is.y - was.y;
      hold();
    } else if (!pinched && walk.length > 1) slid += is.x - was.x;
    fingers.set(e.pointerId, is);
    place();
  };
  const lift = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId) || fingers.size) return;
    const far = Math.abs(slid), by = slid < 0 ? 1 : -1;
    const turns = e.type === "pointerup" && (far > innerWidth / 4 || (far > 24 && far / (e.timeStamp - since) > FLICK_PX_PER_MS));
    pinched = false;
    if (zoomed()) hold();
    else fit(now);
    slid = turns ? -by * (innerWidth + GAP) : 0;
    if (turns) count(by);
    glide(() => { if (turns) turned(by); });
  };

  now = draw(0);
  beside();
  new ResizeObserver(() => { landed?.(); for (const s of sheets()) fit(s); place(); }).observe(v);
  v.addEventListener("wheel", (e) => {
    e.preventDefault();
    landed?.();
    zoom(Math.exp(-e.deltaY * 0.0015), { x: e.clientX, y: e.clientY });
    place();
  }, { passive: false });
  let drag: { sx: number; sy: number } | null = null;
  v.addEventListener("mousedown", (e) => e.preventDefault());
  v.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch") { touch(e); return; }
    if (e.button !== 0) return;
    v.setPointerCapture(e.pointerId);
    drag = { sx: e.clientX - now.x, sy: e.clientY - now.y };
    v.className = `viewer ${cls(vs.viewer, vs.dragging)}`;
  });
  v.addEventListener("pointermove", (e) => {
    const finger = fingers.get(e.pointerId);
    if (finger) follow(e, finger);
    else if (drag) { now.x = e.clientX - drag.sx; now.y = e.clientY - drag.sy; place(); }
  });
  v.addEventListener("pointerup", lift);
  v.addEventListener("pointercancel", lift);
  v.addEventListener("lostpointercapture", () => { drag = null; v.className = `viewer ${cls(vs.viewer)}`; });
  v.addEventListener("dblclick", () => { landed?.(); fit(now); place(); });
}

// Back closes it too, as a phone's photo viewer: it opens on an entry of its own in the tab's history, at the same
// address, which Back leaves and Esc or × steps back off, so Back is never spent on it twice. The router never sees
// those steps, which change no page.
let steppingBack = false;
addEventListener("popstate", (e) => {
  if (viewer) closeViewer(true);
  else if (!steppingBack && !(e.state as { viewer?: boolean } | null)?.viewer) return;
  steppingBack = false;
  e.stopImmediatePropagation();
}, { capture: true });

// Esc, × or Back: the viewer closes, and the chat or page shows the picture last seen, in its middle when it was out of
// sight or under the chat's composer.
export function closeViewer(byBack = false) {
  if (!viewer) return;
  if (!byBack && (history.state as { viewer?: boolean } | null)?.viewer) { steppingBack = true; history.back(); }
  viewer.remove();
  viewer = null;
  step = null;
  const last = walk[at];
  walk = [];
  const el = last?.el?.isConnected ? last.el : last?.find?.(), view = el?.closest(".dock-scroll, .scroll");
  if (!el) last?.reveal?.();
  if (!el || !view) return;
  const r = el.getBoundingClientRect(), box = view.getBoundingClientRect();
  const bottom = view.querySelector(".dock-foot")?.getBoundingClientRect().top ?? box.bottom;
  if (r.top < box.top || r.bottom > bottom) el.scrollIntoView({ block: "center" });
}

const vs = stylex.create({
  viewer: { position: "fixed", inset: 0, zIndex: 30, backgroundColor: color["--bg-app"], overflow: "hidden", cursor: "grab", outline: "none", touchAction: "none" },
  dragging: { cursor: "grabbing" },
  stage: { position: "absolute", left: 0, top: 0, transformOrigin: "0 0" },
  gliding: {
    transitionProperty: "transform",
    transitionDuration: { default: motion["--duration-resize"], [media.still]: "0s" },
    transitionTimingFunction: motion["--ease-glide"],
  },
  picture: { display: "block" },
  close: {
    position: "absolute",
    top: { default: "calc(12px + env(safe-area-inset-top))", [media.phone]: "calc(8px + env(safe-area-inset-top))" },
    right: { default: 12, [media.phone]: 8 },
    width: { default: 28, [media.phone]: 40 },
    height: { default: null, [media.phone]: 40 },
    padding: 0, justifyContent: "center", borderWidth: 0, borderStyle: "none", borderColor: "currentcolor", borderRadius: radius["--radius-pill"],
    backgroundColor: { default: color["--bg-raised"], ":hover": color["--bg-active"] }, backgroundPosition: "0 0",
    color: { default: color["--text-3"], ":hover": color["--text-1"] }, cursor: "pointer",
  },
  help: {
    position: "absolute", bottom: "calc(16px + env(safe-area-inset-bottom))", left: "50%", transform: "translateX(-50%)", fontSize: type["--font-size-xs"], color: color["--text-3"],
    backgroundColor: color["--bg-raised"], borderWidth: "0.5px", borderStyle: "solid", borderColor: color["--border-3"], borderRadius: radius["--radius-pill"],
    paddingBlock: 4, paddingInline: 12, fontVariantNumeric: "tabular-nums", pointerEvents: "none",
  },
  gone: { display: "none" },
});
