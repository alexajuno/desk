import * as stylex from "@stylexjs/stylex";
import { AppMark, AppSwitch, useStore } from "luic";
import { observer } from "mobx-react-lite";
import { useLocation } from "react-router";
import { touch } from "../lib/keys";
import { appHolding, apps } from "../store/apps";
import { ui } from "../store/ui";
import { GLYPH } from "../ui/icons";
import { media } from "luic/media.stylex";
import { openMenu } from "../ui/menu";
import { motion, space } from "luic/tokens.stylex";
import { rail } from "./rail";

const more = () => [
  ...(touch ? [] : [{ label: "Keyboard shortcuts", icon: GLYPH.keys, hint: "Ctrl /", run: () => ui.setKeys(true) }]),
];

function Switch({ size, xstyle }: { size?: number; xstyle: stylex.StyleXStyles }) {
  const { pathname } = useLocation(), list = useStore(apps.list);
  return <AppSwitch apps={list} at={appHolding(pathname).name} title="Apps  O then A" size={size} onPick={apps.go} more={more()} xstyle={xstyle} />;
}

export const RailApps = observer(function RailApps() {
  return <Switch size={rail.wide ? 30 : 24} xstyle={[s.rail, rail.wide && s.wide]} />;
});
// On a phone, at the head of every page. A wider screen shows it on a new chat alone, and only with another app to go to.
export const BarApps = observer(function BarApps({ begins }: { begins?: boolean }) {
  const others = useStore(apps.list).length > 1;
  return <Switch xstyle={[s.bar, begins && others && s.wider]} />;
});

export function openApps() {
  const shown = [...document.querySelectorAll<HTMLElement>("[data-ui=app-switch]")].find((el) => el.offsetParent);
  if (shown) return shown.click();
  const here = appHolding(location.pathname);
  openMenu({ center: true, items: () => apps.list.get().map((app, n) => (
    { label: app.name, icon: <AppMark src={app.mark} />, current: app.href === here.href, num: n + 1, hint: n + 1, run: () => { if (app.href !== here.href) apps.go(app); } }
  )) });
}

const s = stylex.create({
  rail: {
    position: "absolute",
    top: 14,
    left: 8,
    transitionProperty: { default: "background-color, top, left", [media.still]: "background-color" },
    transitionDuration: { default: `${motion["--duration-quick"]}, ${motion["--duration-resize"]}, ${motion["--duration-resize"]}`, [media.still]: motion["--duration-quick"] },
    transitionTimingFunction: motion["--ease-resize"],
  },
  wide: { top: 11, left: 25 },
  bar: { display: { default: "none", [media.phone]: "flex" }, marginLeft: -4, marginRight: space["--space-4"] },
  wider: { display: "flex", marginRight: { default: "auto", [media.phone]: space["--space-4"] } },
});
