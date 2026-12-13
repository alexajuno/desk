import * as stylex from "@stylexjs/stylex";
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { keyOf } from "../lib/keys";
import { closeMenu, MenuList, MenuName, MenuRow, menuTick, openMenu, toggled } from "../ui/menu";
import { color } from "../ui/tokens.stylex";
import { toast } from "../ui/toast";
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
    <div onMouseDown={(e) => e.preventDefault()}>
      <MenuList role="radiogroup" aria-label="Model" onMouseMove={() => setLit(-1)}>
        {models.map((m, i) => (
          <MenuRow key={m.value} role="radio" aria-checked={i === now} on={i === lit} xstyle={styles.model}
            onMouseDown={(e) => { if (e.button === 0) pickModel(s, m); }}>
            <MenuName>{m.name}</MenuName>
            {i === now && menuTick}
          </MenuRow>
        ))}
      </MenuList>
      <div className="effort-head"><span>Effort</span><span className="effort-now">{efforts.length ? effortName(effort) : "None"}</span></div>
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
    <div className="effort-slider" role="slider" tabIndex={-1} aria-label="Effort" aria-disabled={last < 0} aria-valuemin={0} aria-valuemax={Math.max(0, last)}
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
      {at >= 0 && <span className="effort-fill" />}
      {efforts.map((value, i) => <span key={value} className={i <= at ? "effort-stop on" : "effort-stop"} style={along(i)} />)}
      {at >= 0 && <span className="effort-knob" />}
    </div>
  );
}

const styles = stylex.create({
  model: { backgroundColor: { default: null, ":hover": color["--bg-pop-on"] } },
});
