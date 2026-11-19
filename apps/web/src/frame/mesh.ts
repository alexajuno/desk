// oneui's ground, after the phone's Daily Gradient wallpaper, whose colours move through the day: morning blues,
// afternoon blues and greens, evening reds and oranges, night purples and dark blues. The desktop's wallpaper draws
// the same scenes (~/projects/designs/oneui/wallpaper/mesh.py, so a change there comes here too): soft blobs of the
// palette's colours mixed in OKLab on a field bent by two slow waves. Drawn small on a canvas, since the field is
// smooth, and handed to desk.css as --mesh, which the window and the panels lay under their glass (desk.css, oneui).
// Light and dark each have their own four scenes, so the mode still decides how light the ground is; the clock picks
// the scene.

type Moment = "morning" | "afternoon" | "evening" | "night";
type Lab = [number, number, number];

// (x, y, radius) as fractions of the window, the wallpaper's six blobs
const BLOBS = [[0.10, 0.05, 0.55], [0.85, 0.10, 0.40], [0.60, 0.45, 0.45], [0.20, 0.85, 0.50], [0.95, 0.95, 0.40], [0.45, 0.15, 0.30]];

// Each scene: the ground's ramp step, then one per blob in BLOBS' order. A blob's colour in one scene and the next sit
// less than a half-turn of hue apart the way that skips green and yellow, so no change goes muddy.
const SCENES: Record<"light" | "dark", Record<Moment, string[]>> = {
  light: {
    morning: ["blue-200", "blue-400", "violet-200", "teal-200", "blue-300", "blue-500", "blue-100"],
    afternoon: ["blue-300", "blue-600", "violet-300", "teal-300", "green-300", "blue-500", "blue-400"],
    evening: ["orange-200", "orange-400", "violet-300", "violet-200", "red-300", "red-400", "orange-300"],
    night: ["violet-200", "violet-400", "blue-300", "violet-300", "blue-400", "violet-500", "blue-200"],
  },
  dark: {
    morning: ["blue-950", "blue-800", "teal-900", "blue-900", "teal-800", "blue-700", "violet-900"],
    afternoon: ["blue-950", "blue-800", "violet-900", "teal-800", "green-900", "blue-700", "blue-900"],
    evening: ["red-950", "orange-900", "violet-900", "violet-800", "violet-900", "red-800", "orange-950"],
    night: ["blue-950", "violet-900", "blue-800", "violet-800", "blue-900", "violet-700", "blue-900"],
  },
};

// The hours each scene holds from and to; between two, its colours turn into the next one's.
const DAY: [number, Moment][] = [[5, "night"], [6.5, "morning"], [10, "morning"], [11.5, "afternoon"], [16, "afternoon"],
  [17.5, "evening"], [19, "evening"], [20.5, "night"]];

const SIZE = 160; // the canvas's longer side, in pixels
const REDRAW_MS = 10 * 60_000;

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (x: number) => Math.round(255 * Math.min(1, Math.max(0, x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)));

// https://bottosson.github.io/posts/oklab/
function toOklab(hex: string): Lab {
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function toSrgbBytes([L, a, b]: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}

// Two colours blended in OKLCH, the hue taking the shorter way round, so a blue turning orange passes through violet
// and pink as a sunset does; in OKLab it would pass through grey.
function blend([l1, a1, b1]: Lab, [l2, a2, b2]: Lab, t: number): Lab {
  const [c1, c2] = [Math.hypot(a1, b1), Math.hypot(a2, b2)];
  const h1 = Math.atan2(b1, a1);
  const turn = Math.atan2(b2, a2) - h1;
  const h = h1 + (turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI))) * t;
  const c = c1 + (c2 - c1) * t;
  return [l1 + (l2 - l1) * t, c * Math.cos(h), c * Math.sin(h)];
}

// The scene for this hour: each colour blended between the two scenes around it.
function scene(mode: "light" | "dark", hour: number): Lab[] {
  const step = (name: string) => toOklab(getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim());
  const i = DAY.findIndex(([at]) => at > hour);
  const [[fromAt, from], [toAt, to]] = i <= 0 ? [DAY[DAY.length - 1], DAY[0]] : [DAY[i - 1], DAY[i]];
  const t = i <= 0 ? 0 : (hour - fromAt) / (toAt - fromAt);
  return SCENES[mode][from].map((name, k) => blend(step(name), step(SCENES[mode][to][k]), t));
}

function draw(colours: Lab[]): string {
  const aspect = innerWidth / innerHeight;
  const [w, h] = aspect >= 1 ? [SIZE, Math.round(SIZE / aspect)] : [Math.round(SIZE * aspect), SIZE];
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(w, h);
  const [ground, ...blobs] = colours;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const x = i / w, y = j / h;
      // the two waves bend the field, so the blobs float as bent shapes rather than sit as circles
      const wx = x + 0.06 * Math.sin(5.1 * y + 1.3) + 0.03 * Math.sin(9.7 * y + 4.0);
      const wy = y + 0.07 * Math.sin(4.3 * x + 0.4) + 0.03 * Math.sin(8.9 * x + 2.2);
      let total = 0.35;
      const sum = ground.map((c) => c * total) as Lab;
      blobs.forEach((c, k) => {
        const [bx, by, r] = BLOBS[k];
        const weight = Math.exp(-(((wx - bx) * aspect) ** 2 + (wy - by) ** 2) / (2 * r * r * 0.35));
        total += weight;
        for (let n = 0; n < 3; n++) sum[n] += c[n] * weight;
      });
      image.data.set([...toSrgbBytes(sum.map((c) => c / total) as Lab), 255], (j * w + i) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

function paint() {
  const root = document.documentElement;
  if (root.dataset.palette !== "oneui") {
    root.style.removeProperty("--mesh");
    return;
  }
  const now = new Date();
  const mode = root.dataset.theme === "light" ? "light" : "dark";
  root.style.setProperty("--mesh", `url(${draw(scene(mode, now.getHours() + now.getMinutes() / 60))})`);
}

export function watchMesh() {
  paint();
  new MutationObserver(paint).observe(document.documentElement, { attributeFilter: ["data-palette", "data-theme"] });
  setInterval(paint, REDRAW_MS);
  let resized = 0;
  addEventListener("resize", () => {
    clearTimeout(resized);
    resized = window.setTimeout(paint, 300);
  });
}
