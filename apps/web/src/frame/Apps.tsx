import * as stylex from "@stylexjs/stylex";
import { AppSwitch, useStore } from "luic";
import { useLocation } from "react-router";
import { appHolding, apps } from "../store/apps";
import { media } from "../ui/media.stylex";
import { space } from "../ui/tokens.stylex";

function Switch({ xstyle }: { xstyle: stylex.StyleXStyles }) {
  const { pathname } = useLocation(), list = useStore(apps.list);
  return <AppSwitch apps={list} at={appHolding(pathname).name} title="Switch app  O then A" onPick={apps.go} xstyle={xstyle} />;
}

export const RailApps = () => <Switch xstyle={s.rail} />;
export const BarApps = () => <Switch xstyle={s.bar} />;

export const openApps = () => [...document.querySelectorAll<HTMLElement>("[data-ui=app-switch]")].find((el) => el.offsetParent)?.click();

const s = stylex.create({
  rail: { position: "absolute", top: 14, left: 10 },
  bar: { display: { default: "none", [media.phone]: "flex" }, marginLeft: -4, marginRight: space["--space-4"] },
});
