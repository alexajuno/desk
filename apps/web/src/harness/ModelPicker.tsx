// The model chip of the harness's composer and the panel above it: one panel, no submenu. The models by name, each with
// its number, a check on the one the session runs, and right under them Effort as a slider over the steps the model
// takes, a point at each. A model picked closes the panel; the slider moves it not, so both can be set in one go. Ctrl M opens it from
// the composer (SessionPage.tsx); then 1-4 pick a model, ↑ ↓ walk them, ← → move the slider, Enter picks, Esc closes.
// The user's design (25 Nov), after claude.ai's picker, whose Effort opened a menu beside it, and whose extras (lines
// under the names, Recommended, Upgrade, usage) were not wanted.
import { useEffect, useRef, useState } from "react";
import { effortName, loadModels, EFFORTS, type Model, type Runs } from "../sessions/models";

type Set = { model?: string; effort?: string };

const check = (
  <svg className="mp-check" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-6.5" /></svg>
);

export function ModelPicker({ runs, onPick }: { runs: Runs; onPick: (set: Set) => void }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Model[]>([]);
  const [at, setAt] = useState(0); // the model lit
  const root = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const closedAt = useRef(0); // a Space that picked a model comes up on the chip, which would open the panel again

  const now = list.find((m) => m.value === runs.model || m.name === runs.name);
  const steps = now ? EFFORTS.filter(([value]) => now.efforts.includes(value)) : [];
  const step = steps.findIndex(([value]) => value === runs.effort);

  const show = () => void loadModels().then(setList).catch(() => {});
  useEffect(show, []);

  // Ctrl M in the composer.
  const opener = useRef(() => {});
  opener.current = () => (open ? close() : openMenu());
  useEffect(() => {
    const ask = () => opener.current();
    window.addEventListener("desk:model-picker", ask);
    return () => window.removeEventListener("desk:model-picker", ask);
  }, []);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) close(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  function close(refocus = true) {
    closedAt.current = Date.now();
    setOpen(false);
    if (refocus) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(".runs")?.focus());
  }

  function openMenu() {
    show();
    setAt(Math.max(0, list.findIndex((m) => m === now)));
    setOpen(true);
    requestAnimationFrame(() => menu.current?.focus());
  }

  function chooseModel(m: Model) {
    if (m !== now) onPick({ model: m.value });
    close();
  }

  const chooseStep = (n: number) => { if (n !== step && steps[n]) onPick({ effort: steps[n][0] }); };

  function key(e: React.KeyboardEvent) {
    const go = (to: number) => { e.preventDefault(); setAt((to + list.length) % list.length); };
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(list.length - 1);
    else if (/^[1-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (list[+e.key - 1]) { e.preventDefault(); chooseModel(list[+e.key - 1]); }
    } else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && steps.length && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      chooseStep(Math.min(steps.length - 1, Math.max(0, (step < 0 ? 0 : step) + (e.key === "ArrowRight" ? 1 : -1))));
    } else if ((e.key === "Enter" || e.key === " ") && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      if (list[at]) chooseModel(list[at]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation(); // the frame's Esc would also leave the page
      close();
    } else if (e.key === "Tab") close(false);
  }

  return (
    <span className="mp" ref={root}>
      <button className="runs" type="button" title="Model and effort" aria-haspopup="menu" aria-expanded={open} onMouseEnter={show} onFocus={show}
        onClick={() => { if (Date.now() - closedAt.current > 400) open ? close() : openMenu(); }}>
        {runs.name}{runs.effort && <span className="effort">{effortName(runs.effort)}</span>}
        <svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 6.5L8 10l3.5-3.5" /></svg>
      </button>
      {open && (
        <div className="mp-menu" role="menu" tabIndex={-1} ref={menu} onKeyDown={key}>
          {list.map((m, n) => (
            <div key={m.value} className="mp-item" role="menuitemradio" aria-checked={m === now} data-on={at === n ? "" : undefined}
              onPointerMove={() => { if (at !== n) setAt(n); }} onClick={() => chooseModel(m)}>
              <span className="mp-text">{m.name}</span>
              <kbd className="mp-key">{n + 1}</kbd>
              {m === now ? check : <span className="mp-check" />}
            </div>
          ))}
          {steps.length > 0 && (
            <>
              <div className="mp-sep" role="separator" />
              <div className="mp-effort">
                <span className="mp-text">Effort</span>
                <span className="mp-value">{runs.effort ? effortName(runs.effort) : "Default"}</span>
                <div className="mp-track">
                  <i className="mp-rail" aria-hidden="true"><b style={{ width: `${(Math.max(step, 0) / Math.max(steps.length - 1, 1)) * 100}%` }} /></i>
                  <input className="mp-slider" type="range" min={0} max={steps.length - 1} step={1} value={Math.max(step, 0)} aria-label="Effort"
                  aria-valuetext={runs.effort ? effortName(runs.effort) : "Default"}
                  onChange={(e) => chooseStep(+e.target.value)} />
                  <span className="mp-ticks" aria-hidden="true">
                    {steps.map(([value], n) => n !== step && (
                      <i key={value} data-on={n < step ? "" : undefined} style={{ left: `calc(7px + (100% - 14px) * ${n / Math.max(steps.length - 1, 1)})` }} />
                    ))}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </span>
  );
}
