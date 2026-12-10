import { observer } from "mobx-react-lite";
import { useEffect, useRef, type CSSProperties } from "react";
import { extras } from "./theme";

type Flake = { x: string; y: string; s: number; kind: "star" | "dot"; o: number; dx: number; dy: number; dur: number; delay: number; fdur: number; fdelay: number };

function scatter(count: number, seed: number, across: (r: () => number) => [string, string], size: [number, number]): Flake[] {
  let state = seed;
  const r = () => ((state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296);
  return Array.from({ length: count }, (_, i) => {
    const [x, y] = across(r);
    return {
      x, y, s: Math.round((size[0] + r() * (size[1] - size[0])) * (i % 3 === 0 ? 0.55 : 1)), kind: i % 3 === 0 ? "dot" : "star", o: 0.6 + r() * 0.4,
      dx: Math.round(r() * 8 - 2), dy: 6 + Math.round(r() * 8), dur: 18 + Math.round(r() * 14), delay: -Math.round(r() * 20),
      fdur: 22 + Math.round(r() * 14), fdelay: -Math.round((i / count) * 30),
    };
  });
}

const SIDE = scatter(11, 7, (r) => [`${Math.round(4 + r() * 32)}px`, `${Math.round(8 + r() * 84)}%`], [9, 17]);
const BAR = scatter(8, 19, (r) => [`${Math.round(6 + r() * 76)}%`, `${Math.round(r() * 45)}%`], [7, 11]);

const style = (f: Flake) => ({ "--x": f.x, "--y": f.y, "--s": `${f.s}px`, "--o": f.o, "--dx": `${f.dx}px`, "--dy": `${f.dy}px`, "--dur": `${f.dur}s`,
  "--delay": `${f.delay}s`, "--fdur": `${f.fdur}s`, "--fdelay": `${f.fdelay}s` }) as CSSProperties;
const flakes = (list: Flake[]) => list.map((f, i) => <i key={i} className={`flake ${f.kind}`} style={style(f)} />);

const BELL = "M-4.5 7C-4.5 2-3-2 0-2S4.5 2 4.5 7L6 9.4H-6Z";

const bezier = ([a, b, c, d]: number[][], t: number) => {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]);
};
const STEM = [[-2, 102], [14, 80], [32, 46], [54, 4]];
const NEEDLES = (() => {
  let d = "";
  for (let i = 1; i <= 17; i++) {
    const t = i / 18, [x, y] = bezier(STEM, t), [x2, y2] = bezier(STEM, t + 0.02);
    const len = Math.hypot(x2 - x, y2 - y), tx = (x2 - x) / len, ty = (y2 - y) / len, nx = -ty, ny = tx, l = 14 - 6 * t;
    d += `M${x.toFixed(1)} ${y.toFixed(1)}l${(nx * l + tx * 4).toFixed(1)} ${(ny * l + ty * 4).toFixed(1)}M${x.toFixed(1)} ${y.toFixed(1)}l${(-nx * l + tx * 4).toFixed(1)} ${(-ny * l + ty * 4).toFixed(1)}`;
  }
  return d;
})();

export const Decor = observer(function Decor() {
  const bar = useRef<HTMLDivElement>(null);
  const on = extras.decor === "noel";
  useEffect(() => {
    const gap = document.querySelector<HTMLElement>(".status-gap");
    if (!on || !gap || !bar.current) return;
    const place = () => {
      const r = gap.getBoundingClientRect();
      bar.current?.style.setProperty("--gap-x", `${r.left}px`);
      bar.current?.style.setProperty("--gap-w", `${r.width}px`);
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(gap);
    return () => watch.disconnect();
  }, [on]);
  if (!on) return null;
  return (
    <div className="decor" aria-hidden="true">
      <div className="decor-side">
        <div className="decor-sky">{flakes(SIDE)}</div>
        <svg className="decor-trim" viewBox="0 0 42 58" width="42" height="58">
          <path className="leaf" d="M21 10C13 0 3 2 0 9 6 14 16 15 21 10ZM21 10C29 0 39 2 42 9 36 14 26 15 21 10Z" />
          <circle className="gold" cx="21" cy="10" r="2" />
          <path className="cord" d="M12 11V24M32 11V36" />
          <path className="gold" d={BELL} transform="translate(12 26)" />
          <circle className="gold" cx="12" cy="37.2" r="1.4" />
          <path className="gold" d={BELL} transform="translate(32 38)" />
          <circle className="gold" cx="32" cy="49.2" r="1.4" />
        </svg>
      </div>
      <div className="decor-bar" ref={bar}>{flakes(BAR)}</div>
      <svg className="decor-bough" viewBox="0 0 56 104" width="56" height="104">
        <path className="needles" d={NEEDLES} />
        <path className="twig" d={`M${STEM[0]}C${STEM[1]} ${STEM[2]} ${STEM[3]}`} />
      </svg>
      <span className="decor-snow" />
    </div>
  );
});
