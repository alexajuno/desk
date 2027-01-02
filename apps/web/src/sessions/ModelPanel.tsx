import * as stylex from "@stylexjs/stylex";
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { keyOf } from "../lib/keys";
import { closeMenu, MenuList, MenuName, MenuRow, MenuTick, openMenu, toggled } from "../ui/menu";
import { media } from "luic/media.stylex";
import { color, radius, shadow, space, type } from "luic/tokens.stylex";
import { toast } from "luic";
import type { LiveSession } from "./live";
import { EFFORTS, effortName, loadModels, modelList, refreshModels, savedEffort, type Model, type Runs } from "./models";

const sliding = observable.box<string | null>(null);
const slideTo = (effort: string | null) => runInAction(() => sliding.set(effort));
export const slidingTo = () => sliding.get();

const MODIFIERS = ["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"];

const listedFor = (runs: Runs) => modelList().find((m) => m.value === runs.model || m.name === runs.name);

function effortsOf(runs: Runs) {
  const takes = listedFor(runs)?.efforts ?? runs.efforts ?? [];
  return EFFORTS.map(([value]) => value).filter((value) => takes.includes(value));
}

function pickModel(s: LiveSession, m: Model) {
  const runs = s.meta?.runs;
  if (!runs || listedFor(runs) === m) return;
  void s.pick({ model: m.value, ...(m.effort && { effort: m.effort }) }, { name: m.name, effort: m.effort, efforts: m.efforts });
}

async function pickEffort(s: LiveSession, effort: string) {
  const runs = s.meta?.runs;
  if (!runs || runs.effort === effort) return;
  const on = listedFor(runs);
  if ((await s.pick({ effort })) && on && effort !== "max") savedEffort(on.value, effort);
}

export async function openModels(anchor: HTMLElement, s: LiveSession, shown: (open: boolean) => void) {
  if (toggled(anchor)) return;
  try {
    await loadModels();
  } catch (error) {
    return toast((error as Error).message);
  }
  if (!anchor.isConnected) return;
  openMenu({ anchor, end: true, className: "model-panel", items: () => [], render: () => <Panel s={s} />,
    onClose: () => { slideTo(null); shown(false); } });
  shown(true);
  void refreshModels().catch(() => {});
}

const Panel = observer(function Panel({ s }: { s: LiveSession }) {
  const [lit, setLit] = useState(-1);
  const runs = s.meta?.runs, models = modelList();
  const efforts = runs ? effortsOf(runs) : [], effort = sliding.get() ?? runs?.effort ?? "";
  const now = runs ? models.indexOf(listedFor(runs)!) : -1;

  const press = useRef<(e: KeyboardEvent) => void>(() => {});
  press.current = (e) => {
    const k = keyOf(e);
    if (k === "Escape" || MODIFIERS.includes(k)) return;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    if (plain && (k === "ArrowDown" || k === "ArrowUp")) {
      const from = lit < 0 ? now : lit;
      setLit(Math.max(0, Math.min(models.length - 1, k === "ArrowDown" ? from + 1 : from < 0 ? models.length - 1 : from - 1)));
    } else if (plain && (k === "ArrowLeft" || k === "ArrowRight")) {
      const at = efforts.indexOf(effort) + (k === "ArrowRight" ? 1 : -1);
      if (efforts[at]) void pickEffort(s, efforts[at]);
    } else {
      const picked = plain && k === "Enter" ? models[lit] : undefined;
      closeMenu();
      if (!picked) return;
      pickModel(s, picked);
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => press.current(e);
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <div {...stylex.props(styles.panel)} onMouseDown={(e) => e.preventDefault()}>
      <MenuList role="radiogroup" aria-label="Model" onMouseMove={() => setLit(-1)}>
        {models.map((m, i) => (
          <MenuRow key={m.value} role="radio" aria-checked={i === now} on={i === lit} xstyle={styles.model}
            onMouseDown={(e) => { if (e.button === 0) pickModel(s, m); }}>
            <MenuName>{m.name}</MenuName>
            {i === now && <MenuTick />}
          </MenuRow>
        ))}
      </MenuList>
      <div {...stylex.props(styles.head)}><span>Effort</span><span {...stylex.props(styles.now)}>{efforts.length ? effortName(effort) : "None"}</span></div>
      <Slider efforts={efforts} effort={effort} onSet={(to) => void pickEffort(s, to)} />
    </div>
  );
});

function Slider({ efforts, effort, onSet }: { efforts: string[]; effort: string; onSet: (effort: string) => void }) {
  const at = efforts.indexOf(effort), last = efforts.length - 1;
  const under = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), end = r.height / 2;
    return efforts[Math.max(0, Math.min(last, Math.round(((e.clientX - r.left - end) / (r.width - 2 * end)) * last)))];
  };
  const held = (e: PointerEvent<HTMLDivElement>) => e.currentTarget.hasPointerCapture(e.pointerId);
  const along = (i: number) => ({ "--at": last > 0 ? i / last : 0 }) as CSSProperties;
  return (
    <div {...stylex.props(styles.slider)} role="slider" tabIndex={-1} aria-label="Effort" aria-disabled={last < 0} aria-valuemin={0} aria-valuemax={Math.max(0, last)}
      aria-valuenow={Math.max(0, at)} aria-valuetext={efforts.length ? effortName(effort) : "None"} style={along(at)}
      onPointerDown={(e) => {
        if (e.button !== 0 || last < 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        slideTo(under(e));
      }}
      onPointerMove={(e) => { if (held(e)) slideTo(under(e)); }}
      onPointerUp={(e) => {
        if (!held(e)) return;
        onSet(under(e));
        slideTo(null);
      }}
      onPointerCancel={() => slideTo(null)}>
      {at >= 0 && <span {...stylex.props(styles.mark, styles.fill)} />}
      {efforts.map((value, i) => <span key={value} {...stylex.props(styles.mark, styles.stop, i <= at && styles.stopOn)} style={along(i)} />)}
      {at >= 0 && <span {...stylex.props(styles.mark, styles.knob)} />}
    </div>
  );
}

const GLIDE = "cubic-bezier(0.23, 1, 0.32, 1)";

const styles = stylex.create({
  model: { backgroundColor: { default: null, ":hover": color["--bg-pop-on"] } },
  panel: { paddingInline: 0, paddingBottom: space["--space-12"] },
  head: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    height: { default: 32, [media.phone]: 44 },
    marginTop: space["--space-4"],
    paddingBlock: 0,
    paddingInline: space["--space-12"],
    borderTopWidth: "0.5px",
    borderTopStyle: "solid",
    borderTopColor: color["--border-pop"],
    color: color["--text-1"],
  },
  now: { fontSize: type["--font-size-xs"], color: color["--text-3"] },
  slider: {
    position: "relative",
    height: { default: 24, [media.phone]: 36 },
    marginBlock: 0,
    marginInline: space["--space-12"],
    borderRadius: radius["--radius-pill"],
    backgroundColor: "color-mix(in srgb, var(--text-1) 10%, transparent)",
    cursor: "pointer",
    touchAction: "none",
  },
  mark: { position: "absolute", pointerEvents: "none" },
  fill: {
    top: 0,
    bottom: 0,
    left: 0,
    width: { default: "calc(24px + var(--at) * (100% - 24px))", [media.phone]: "calc(36px + var(--at) * (100% - 36px))" },
    borderRadius: radius["--radius-pill"],
    backgroundColor: "color-mix(in srgb, var(--text-1) 18%, transparent)",
    transitionProperty: { default: "width", [media.still]: "none" },
    transitionDuration: { default: "0.3s", [media.still]: "0s" },
    transitionTimingFunction: { default: GLIDE, [media.still]: "ease" },
  },
  stop: {
    top: { default: 10, [media.phone]: 16 },
    left: { default: "calc(10px + var(--at) * (100% - 24px))", [media.phone]: "calc(16px + var(--at) * (100% - 36px))" },
    width: 4,
    height: 4,
    borderRadius: "50%",
    backgroundColor: color["--text-4"],
  },
  stopOn: { backgroundColor: color["--text-3"] },
  knob: {
    top: 2,
    left: { default: "calc(2px + var(--at) * (100% - 24px))", [media.phone]: "calc(2px + var(--at) * (100% - 36px))" },
    width: { default: 20, [media.phone]: 32 },
    height: { default: 20, [media.phone]: 32 },
    borderRadius: "50%",
    backgroundColor: color["--switch-knob"],
    boxShadow: shadow["--shadow-knob"],
    transitionProperty: { default: "left", [media.still]: "none" },
    transitionDuration: { default: "0.3s", [media.still]: "0s" },
    transitionTimingFunction: { default: GLIDE, [media.still]: "ease" },
  },
});
