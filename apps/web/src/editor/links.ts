import { go } from "../app/nav";
import { unfoldTo } from "../ui/folds";

export function openLink(href: string, newTab = false) {
  if (href.startsWith("#")) {
    const target = document.getElementById(decodeURIComponent(href.slice(1)));
    unfoldTo(target);
    target?.scrollIntoView();
    return;
  }
  const url = new URL(href, location.href);
  if (!/^https?:$/.test(url.protocol)) location.href = url.href; // mailto: and the like go to their own app
  else if (newTab || url.origin !== location.origin) window.open(url.href, "_blank", "noopener");
  else go(url.pathname + url.search + url.hash);
}
