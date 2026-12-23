// desk's toast at the bottom right of the window: what an action did, and Undo where it can be undone.
import * as stylex from "@stylexjs/stylex";
import { action, makeObservable, observableRef } from "mobx";
import { observer } from "mobx-react-lite";
import { type Ref, useEffect, useLayoutEffect, useRef } from "react";
import { media } from "./media.stylex";
import { sx } from "./sx";
import { color, part, radius, shadow, space, type } from "./tokens.stylex";

interface ToastAction {
  label: string;
  kbd?: string;
  run: () => unknown;
}

class Toasts {
  current: { text: string; action?: ToastAction; id: number } | null = null;
  private count = 0;

  constructor() {
    makeObservable(this, { current: observableRef, show: action, hide: action });
  }

  show(text: string, act?: ToastAction) {
    this.current = { text, action: act, id: ++this.count };
  }

  hide(id?: number) {
    if (id === undefined || this.current?.id === id) this.current = null;
  }
}

export const toasts = new Toasts();
export const toast = (text: string, act?: ToastAction) => toasts.show(text, act);

export const ToastHost = observer(function ToastHost() {
  const t = toasts.current;
  const ref = useRef<HTMLDivElement>(null);
  // In the corner it would cover a chat's reply box, the model chip and send at its right end, so it rises above one.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      el.style.bottom = "";
      const r = el.getBoundingClientRect();
      for (const box of document.querySelectorAll("[data-ui=composer]")) {
        const b = box.getBoundingClientRect();
        if (b.left < r.right && r.left < b.right && b.top < r.bottom && r.top < b.bottom) el.style.bottom = `${innerHeight - b.top + 8}px`;
      }
    };
    place();
    const drawn = new MutationObserver(place);
    drawn.observe(document.body, { childList: true, subtree: true });
    return () => drawn.disconnect();
  }, [t]);
  useEffect(() => {
    if (!t) return;
    const timer = setTimeout(() => toasts.hide(t.id), t.action ? 8000 : 3000);
    return () => clearTimeout(timer);
  }, [t]);
  if (!t) return null;
  return <Toast key={t.id} ref={ref} text={t.text} action={t.action && { ...t.action, run: () => { toasts.hide(t.id); t.action!.run(); } }} />;
});

export function Toast({ text, action: act, xstyle, ref }: { text: string; action?: ToastAction; xstyle?: stylex.StyleXStyles; ref?: Ref<HTMLDivElement> }) {
  return (
    <div {...sx("toast", s.toast, !act && s.bare, xstyle)} role="status" ref={ref}>
      <span>{text}</span>
      {act && (
        <>
          <span {...stylex.props(s.dot)}>·</span>
          <button {...sx("undo", s.undo)} onClick={act.run}>{act.label}</button>
          {act.kbd && <kbd>{act.kbd}</kbd>}
        </>
      )}
    </div>
  );
}

const s = stylex.create({
  toast: {
    position: "fixed",
    right: { default: 16, [media.phone]: 8 },
    left: { default: null, [media.phone]: 8 },
    bottom: { default: "calc(var(--status-bar-h) + 32px)", [media.phone]: `calc(${part["--floor"]} + 8px)` },
    zIndex: 40, display: "flex", alignItems: "center", gap: space["--space-8"], height: 40,
    paddingBlock: 0, paddingLeft: 14, paddingRight: 8,
    backgroundColor: color["--bg-pop"], borderWidth: "0.5px", borderStyle: "solid", borderColor: color["--border-pop"],
    borderRadius: radius["--radius-field"], boxShadow: shadow["--shadow-pop"], fontSize: type["--font-size-sm"], color: color["--text-1"],
  },
  bare: { paddingRight: 14 },
  dot: { color: color["--text-4"] },
  undo: {
    height: 26, paddingBlock: 0, paddingInline: 8, borderWidth: 0, borderStyle: "none", borderColor: "currentcolor",
    backgroundColor: { default: "transparent", ":hover": color["--bg-pop-on"] }, backgroundPosition: "0 0", color: color["--text-1"],
  },
});
