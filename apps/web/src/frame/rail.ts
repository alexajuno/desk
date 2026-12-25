import { RAIL } from "luic";
import { observable, runInAction } from "mobx";

const kept = () => localStorage.rail === "wide";
export const rail = observable({ wide: kept() });

function draw(wide: boolean) {
  runInAction(() => { rail.wide = wide; });
  document.documentElement.style.setProperty("--rail-w", `${wide ? RAIL.wide : RAIL.narrow}px`);
}

export function setWide(wide: boolean) {
  if (wide) localStorage.rail = "wide";
  else delete localStorage.rail;
  draw(wide);
}

addEventListener("storage", () => draw(kept()));
