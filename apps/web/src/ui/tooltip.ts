import { installTooltips as install } from "luic";
import { ID } from "../lib/desk";
import { issues } from "../store/issues";

export { showTip, tipSample, tipShownFor } from "luic";

export function installTooltips() {
  document.addEventListener("mouseover", (e) => {
    const a = (e.target as Element).closest?.<HTMLElement>(".description a");
    if (a) a.dataset.tipSide = "start";
  }, true);
  document.addEventListener("mouseover", (e) => {
    const a = (e.target as Element).closest?.<HTMLElement>("a[href^='/issue/']");
    const id = a?.getAttribute("href")!.slice("/issue/".length) ?? "";
    if (!a || a.dataset.tip || !ID.test(id)) return;
    const slug = issues.slugOfId(id), title = slug && issues.bySlug.get(slug)?.title;
    if (title) a.dataset.tip = title;
  }, true);
  install();
}

export const groupTip = (collapsed: boolean) => {
  const verb = collapsed ? "expand" : "collapse";
  return `  T  to ${verb} group\n  Alt Click  to ${verb} all`;
};
