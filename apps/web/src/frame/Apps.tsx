import * as stylex from "@stylexjs/stylex";
import { AppSwitch, useStore } from "luic";
import { observer } from "mobx-react-lite";
import { useLocation } from "react-router";
import { go } from "../app/nav";
import { appHolding, apps } from "../store/apps";
import { EXTENSIONS_ICON, GLYPH } from "../ui/icons";
import { media } from "../ui/media.stylex";
import { motion, space } from "../ui/tokens.stylex";
import { rail } from "./rail";

const MORE = [
  { label: "Settings", icon: GLYPH.sliders, hint: "Ctrl ,", run: () => go("/settings") },
  { label: "Extensions", icon: EXTENSIONS_ICON, hint: "G then X", run: () => go("/extensions") },
];

function Switch({ size, xstyle }: { size?: number; xstyle: stylex.StyleXStyles }) {
  const { pathname } = useLocation(), list = useStore(apps.list);
  return <AppSwitch apps={list} at={appHolding(pathname).name} title="Apps and settings  O then A" size={size} onPick={apps.go} more={MORE} xstyle={xstyle} />;
}

export const RailApps = observer(function RailApps() {
  return <Switch size={rail.wide ? 30 : 24} xstyle={[s.rail, rail.wide && s.wide]} />;
});
export const FootApps = () => <Switch size={16} xstyle={s.foot} />;
export const BarApps = () => <Switch xstyle={s.bar} />;

export const openApps = () => [...document.querySelectorAll<HTMLElement>("[data-ui=app-switch]")].find((el) => el.offsetParent)?.click();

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
  foot: { marginLeft: -4, marginRight: -6 },
  bar: { display: { default: "none", [media.phone]: "flex" }, marginLeft: -4, marginRight: space["--space-4"] },
});
