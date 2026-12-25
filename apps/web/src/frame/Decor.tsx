import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, useRef, type CSSProperties } from "react";
import { useLocation } from "react-router";
import { media } from "../ui/media.stylex";
import { color } from "../ui/tokens.stylex";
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
const flakes = (list: Flake[], fall: boolean) => list.map((f, i) => (
  <i key={i} {...stylex.props(s.flake, s[f.kind], fall && s.fall)} style={style(f)} />
));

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
  const on = extras.decor === "noel", fall = extras.dark;
  const settings = useLocation().pathname.startsWith("/settings");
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
    <div {...stylex.props(s.decor)} aria-hidden="true">
      <div {...stylex.props(s.fixed, s.side, settings && s.gone)}>
        <div {...stylex.props(s.sky)}>{flakes(SIDE, fall)}</div>
        <svg {...stylex.props(s.trim)} viewBox="0 0 42 58" width="42" height="58">
          <path {...stylex.props(s.leaf)} d="M21 10C13 0 3 2 0 9 6 14 16 15 21 10ZM21 10C29 0 39 2 42 9 36 14 26 15 21 10Z" />
          <circle {...stylex.props(s.gold)} cx="21" cy="10" r="2" />
          <path {...stylex.props(s.cord)} d="M12 11V24M32 11V36" />
          <path {...stylex.props(s.gold)} d={BELL} transform="translate(12 26)" />
          <circle {...stylex.props(s.gold)} cx="12" cy="37.2" r="1.4" />
          <path {...stylex.props(s.gold)} d={BELL} transform="translate(32 38)" />
          <circle {...stylex.props(s.gold)} cx="32" cy="49.2" r="1.4" />
        </svg>
      </div>
      <div {...stylex.props(s.fixed, s.bar)} ref={bar}>{flakes(BAR, fall)}</div>
      <svg {...stylex.props(s.fixed, s.bough)} viewBox="0 0 56 104" width="56" height="104">
        <path {...stylex.props(s.needles)} d={NEEDLES} />
        <path {...stylex.props(s.twig)} d={`M${STEM[0]}C${STEM[1]} ${STEM[2]} ${STEM[3]}`} />
      </svg>
      <span {...stylex.props(s.snow)} />
    </div>
  );
});

const STAR = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cg stroke='currentColor' stroke-width='1.3' stroke-linecap='round' fill='none'%3E%3Cpath d='M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5'/%3E%3Cpath d='M6.2 3l1.8 1.5L9.8 3M6.2 13 8 11.5 9.8 13'/%3E%3C/g%3E%3C/svg%3E")`;
const SNOW_SHADE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 360 18' preserveAspectRatio='none'%3E%3Cpath d='M0.0 12.21L3.0 12.21L6.0 12.11L9.0 11.96L12.0 11.81L15.0 11.72L18.0 11.70L21.0 11.78L24.0 11.93L27.0 12.11L30.0 12.26L33.0 12.33L36.0 12.28L39.0 12.08L42.0 11.76L45.0 11.34L48.0 10.89L51.0 10.48L54.0 10.16L57.0 9.98L60.0 9.98L63.0 10.13L66.0 10.40L69.0 10.73L72.0 11.07L75.0 11.35L78.0 11.54L81.0 11.61L84.0 11.59L87.0 11.51L90.0 11.42L93.0 11.37L96.0 11.40L99.0 11.54L102.0 11.78L105.0 12.07L108.0 12.37L111.0 12.61L114.0 12.75L117.0 12.74L120.0 12.56L123.0 12.23L126.0 11.81L129.0 11.35L132.0 10.91L135.0 10.57L138.0 10.37L141.0 10.31L144.0 10.38L147.0 10.56L150.0 10.77L153.0 10.97L156.0 11.11L159.0 11.15L162.0 11.11L165.0 11.00L168.0 10.87L171.0 10.78L174.0 10.77L177.0 10.88L180.0 11.12L183.0 11.47L186.0 11.87L189.0 12.28L192.0 12.62L195.0 12.84L198.0 12.90L201.0 12.78L204.0 12.52L207.0 12.16L210.0 11.76L213.0 11.39L216.0 11.10L219.0 10.93L222.0 10.88L225.0 10.92L228.0 11.03L231.0 11.14L234.0 11.20L237.0 11.18L240.0 11.07L243.0 10.87L246.0 10.64L249.0 10.41L252.0 10.26L255.0 10.23L258.0 10.34L261.0 10.61L264.0 11.00L267.0 11.46L270.0 11.92L273.0 12.31L276.0 12.58L279.0 12.70L282.0 12.66L285.0 12.49L288.0 12.23L291.0 11.95L294.0 11.70L297.0 11.54L300.0 11.47L303.0 11.49L306.0 11.57L309.0 11.67L312.0 11.72L315.0 11.70L318.0 11.56L321.0 11.31L324.0 10.97L327.0 10.61L330.0 10.27L333.0 10.03L336.0 9.93L339.0 9.99L342.0 10.22L345.0 10.58L348.0 11.01L351.0 11.44L354.0 11.82L357.0 12.08L360.0 12.21L360.0 15.21L357.0 15.08L354.0 14.82L351.0 14.44L348.0 14.01L345.0 13.58L342.0 13.22L339.0 12.99L336.0 12.93L333.0 13.03L330.0 13.27L327.0 13.61L324.0 13.97L321.0 14.31L318.0 14.56L315.0 14.70L312.0 14.72L309.0 14.67L306.0 14.57L303.0 14.49L300.0 14.47L297.0 14.54L294.0 14.70L291.0 14.95L288.0 15.23L285.0 15.49L282.0 15.66L279.0 15.70L276.0 15.58L273.0 15.31L270.0 14.92L267.0 14.46L264.0 14.00L261.0 13.61L258.0 13.34L255.0 13.23L252.0 13.26L249.0 13.41L246.0 13.64L243.0 13.87L240.0 14.07L237.0 14.18L234.0 14.20L231.0 14.14L228.0 14.03L225.0 13.92L222.0 13.88L219.0 13.93L216.0 14.10L213.0 14.39L210.0 14.76L207.0 15.16L204.0 15.52L201.0 15.78L198.0 15.90L195.0 15.84L192.0 15.62L189.0 15.28L186.0 14.87L183.0 14.47L180.0 14.12L177.0 13.88L174.0 13.77L171.0 13.78L168.0 13.87L165.0 14.00L162.0 14.11L159.0 14.15L156.0 14.11L153.0 13.97L150.0 13.77L147.0 13.56L144.0 13.38L141.0 13.31L138.0 13.37L135.0 13.57L132.0 13.91L129.0 14.35L126.0 14.81L123.0 15.23L120.0 15.56L117.0 15.74L114.0 15.75L111.0 15.61L108.0 15.37L105.0 15.07L102.0 14.78L99.0 14.54L96.0 14.40L93.0 14.37L90.0 14.42L87.0 14.51L84.0 14.59L81.0 14.61L78.0 14.54L75.0 14.35L72.0 14.07L69.0 13.73L66.0 13.40L63.0 13.13L60.0 12.98L57.0 12.98L54.0 13.16L51.0 13.48L48.0 13.89L45.0 14.34L42.0 14.76L39.0 15.08L36.0 15.28L33.0 15.33L30.0 15.26L27.0 15.11L24.0 14.93L21.0 14.78L18.0 14.70L15.0 14.72L12.0 14.81L9.0 14.96L6.0 15.11L3.0 15.21L0.0 15.21Z'/%3E%3C/svg%3E")`;
const SNOW = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 360 18' preserveAspectRatio='none'%3E%3Cpath d='M0.0 7.30L3.0 7.91L6.0 8.23L9.0 8.18L12.0 7.79L15.0 7.21L18.0 6.63L21.0 6.22L24.0 6.06L27.0 6.14L30.0 6.34L33.0 6.52L36.0 6.58L39.0 6.47L42.0 6.27L45.0 6.06L48.0 5.94L51.0 5.94L54.0 6.01L57.0 6.03L60.0 5.85L63.0 5.40L66.0 4.69L69.0 3.84L72.0 3.04L75.0 2.48L78.0 2.29L81.0 2.48L84.0 2.94L87.0 3.52L90.0 4.06L93.0 4.46L96.0 4.72L99.0 4.92L102.0 5.16L105.0 5.50L108.0 5.94L111.0 6.39L114.0 6.72L117.0 6.81L120.0 6.64L123.0 6.28L126.0 5.88L129.0 5.62L132.0 5.63L135.0 5.96L138.0 6.52L141.0 7.16L144.0 7.69L147.0 7.97L150.0 7.96L153.0 7.71L156.0 7.35L159.0 7.00L162.0 6.71L165.0 6.47L168.0 6.20L171.0 5.79L174.0 5.21L177.0 4.47L180.0 3.70L183.0 3.09L186.0 2.77L189.0 2.82L192.0 3.21L195.0 3.79L198.0 4.37L201.0 4.78L204.0 4.94L207.0 4.86L210.0 4.66L213.0 4.48L216.0 4.42L219.0 4.53L222.0 4.73L225.0 4.94L228.0 5.06L231.0 5.06L234.0 4.99L237.0 4.97L240.0 5.15L243.0 5.60L246.0 6.31L249.0 7.16L252.0 7.96L255.0 8.52L258.0 8.71L261.0 8.52L264.0 8.06L267.0 7.48L270.0 6.94L273.0 6.54L276.0 6.28L279.0 6.08L282.0 5.84L285.0 5.50L288.0 5.06L291.0 4.61L294.0 4.28L297.0 4.19L300.0 4.36L303.0 4.72L306.0 5.12L309.0 5.38L312.0 5.37L315.0 5.04L318.0 4.48L321.0 3.84L324.0 3.31L327.0 3.03L330.0 3.04L333.0 3.29L336.0 3.65L339.0 4.00L342.0 4.29L345.0 4.53L348.0 4.80L351.0 5.21L354.0 5.79L357.0 6.53L360.0 7.30L360.0 13.41L357.0 13.28L354.0 13.02L351.0 12.64L348.0 12.21L345.0 11.78L342.0 11.42L339.0 11.19L336.0 11.13L333.0 11.23L330.0 11.47L327.0 11.81L324.0 12.17L321.0 12.51L318.0 12.76L315.0 12.90L312.0 12.92L309.0 12.87L306.0 12.77L303.0 12.69L300.0 12.67L297.0 12.74L294.0 12.90L291.0 13.15L288.0 13.43L285.0 13.69L282.0 13.86L279.0 13.90L276.0 13.78L273.0 13.51L270.0 13.12L267.0 12.66L264.0 12.20L261.0 11.81L258.0 11.54L255.0 11.43L252.0 11.46L249.0 11.61L246.0 11.84L243.0 12.07L240.0 12.27L237.0 12.38L234.0 12.40L231.0 12.34L228.0 12.23L225.0 12.12L222.0 12.08L219.0 12.13L216.0 12.30L213.0 12.59L210.0 12.96L207.0 13.36L204.0 13.72L201.0 13.98L198.0 14.10L195.0 14.04L192.0 13.82L189.0 13.48L186.0 13.07L183.0 12.67L180.0 12.32L177.0 12.08L174.0 11.97L171.0 11.98L168.0 12.07L165.0 12.20L162.0 12.31L159.0 12.35L156.0 12.31L153.0 12.17L150.0 11.97L147.0 11.76L144.0 11.58L141.0 11.51L138.0 11.57L135.0 11.77L132.0 12.11L129.0 12.55L126.0 13.01L123.0 13.43L120.0 13.76L117.0 13.94L114.0 13.95L111.0 13.81L108.0 13.57L105.0 13.27L102.0 12.98L99.0 12.74L96.0 12.60L93.0 12.57L90.0 12.62L87.0 12.71L84.0 12.79L81.0 12.81L78.0 12.74L75.0 12.55L72.0 12.27L69.0 11.93L66.0 11.60L63.0 11.33L60.0 11.18L57.0 11.18L54.0 11.36L51.0 11.68L48.0 12.09L45.0 12.54L42.0 12.96L39.0 13.28L36.0 13.48L33.0 13.53L30.0 13.46L27.0 13.31L24.0 13.13L21.0 12.98L18.0 12.90L15.0 12.92L12.0 13.01L9.0 13.16L6.0 13.31L3.0 13.41L0.0 13.41Z'/%3E%3C/svg%3E")`;

const drift = stylex.keyframes({
  from: { transform: "translate3d(0, 0, 0)" },
  to: { transform: "translate3d(var(--dx, 4px), var(--dy, 10px), 0)" },
});

const falling = stylex.keyframes({
  "0%": { transform: "translate3d(0, -14px, 0)", opacity: 0 },
  "12%": { opacity: "var(--o, 0.7)" },
  "88%": { opacity: "var(--o, 0.7)" },
  "100%": { transform: "translate3d(var(--dx, 6px), var(--fall), 0)", opacity: 0 },
});

const SKY = `linear-gradient(to bottom, transparent 0 100px, ${color["--text-1"]} 124px calc(50% - 120px), transparent calc(50% - 96px) calc(50% + 96px), ${color["--text-1"]} calc(50% + 120px))`;
const EDGE = `linear-gradient(90deg, transparent, ${color["--text-1"]} 5%, ${color["--text-1"]} 95%, transparent)`;

const s = stylex.create({
  decor: { display: { default: "contents", [media.phone]: "none" } },
  fixed: { position: "fixed", zIndex: 0, pointerEvents: "none", overflow: "hidden" },
  side: { top: 0, left: 0, bottom: "var(--status-bar-h)", width: "var(--side-w)", "--fall": "calc(100vh - var(--status-bar-h) - 24px)" },
  gone: { display: "none" },
  bar: { left: "var(--gap-x, 40px)", width: "var(--gap-w, 0px)", bottom: 0, height: "var(--status-bar-h)", "--fall": "var(--status-bar-h)" },
  bough: { left: 0, bottom: "var(--status-bar-h)", width: 56, height: 100, overflow: "visible" },
  sky: { position: "absolute", inset: 0, maskImage: SKY },
  trim: { position: "absolute", top: 18, left: "calc(50% - 21px)", width: 42, height: 58, overflow: "visible" },
  leaf: { fill: "var(--decor-green)" },
  gold: { fill: "var(--decor-gold)" },
  cord: { stroke: "var(--decor-gold)", fill: "none", strokeWidth: 1, strokeLinecap: "round" },
  twig: { stroke: "var(--decor-pine)", fill: "none", strokeWidth: 2, strokeLinecap: "round" },
  needles: { stroke: "var(--decor-pine)", fill: "none", strokeWidth: 1.5, strokeLinecap: "round", opacity: 0.9 },
  flake: {
    position: "absolute",
    top: "var(--y, 0)",
    left: "var(--x, 0)",
    width: "var(--s, 10px)",
    height: "var(--s, 10px)",
    opacity: "var(--o, 0.7)",
    animationName: { default: drift, [media.still]: "none" },
    animationDuration: { default: "var(--dur, 22s)", [media.still]: "0s" },
    animationTimingFunction: "ease-in-out",
    animationDelay: { default: "var(--delay, 0s)", [media.still]: "0s" },
    animationIterationCount: { default: "infinite", [media.still]: 1 },
    animationDirection: { default: "alternate", [media.still]: "normal" },
    willChange: "transform, opacity",
  },
  star: {
    backgroundColor: "var(--flake)",
    maskImage: STAR,
    maskPosition: "center",
    maskSize: "contain",
    maskRepeat: "no-repeat",
  },
  dot: { borderRadius: "50%", backgroundImage: "radial-gradient(circle, var(--flake-soft) 35%, transparent 72%)" },
  fall: {
    top: { default: 0, [media.still]: "var(--y, 0)" },
    animationName: { default: falling, [media.still]: "none" },
    animationDuration: { default: "var(--fdur, 28s)", [media.still]: "0s" },
    animationTimingFunction: { default: "linear", [media.still]: "ease" },
    animationDelay: { default: "var(--fdelay, 0s)", [media.still]: "0s" },
    animationIterationCount: { default: "infinite", [media.still]: 1 },
    animationDirection: "normal",
  },
  snow: {
    position: "fixed",
    zIndex: 6,
    top: 4,
    left: "var(--side-w)",
    right: 8,
    height: 18,
    pointerEvents: "none",
    maskImage: EDGE,
    "::before": {
      content: "\"\"",
      position: "absolute",
      inset: 0,
      maskRepeat: "repeat-x",
      maskSize: "360px 18px",
      backgroundColor: "var(--snow-shade)",
      maskImage: SNOW_SHADE,
    },
    "::after": {
      content: "\"\"",
      position: "absolute",
      inset: 0,
      maskRepeat: "repeat-x",
      maskSize: "360px 18px",
      backgroundColor: "var(--snow)",
      maskImage: SNOW,
    },
  },
});
