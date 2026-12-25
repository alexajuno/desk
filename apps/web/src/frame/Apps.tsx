import * as stylex from "@stylexjs/stylex";
import { AppSwitch, useStore } from "luic";
import { apps } from "../store/apps";
import { media } from "../ui/media.stylex";
import { space } from "../ui/tokens.stylex";

const Switch = ({ xstyle }: { xstyle: stylex.StyleXStyles }) => <AppSwitch apps={useStore(apps.list)} at="desk" title="Switch app  O then A" onPick={apps.go} xstyle={xstyle} />;

export const RailApps = () => <Switch xstyle={s.rail} />;
export const BarApps = () => <Switch xstyle={s.bar} />;

export const openApps = () => [...document.querySelectorAll<HTMLElement>("[data-ui=app-switch]")].find((el) => el.offsetParent)?.click();

const s = stylex.create({
  rail: { position: "absolute", top: 14, left: 10 },
  bar: { display: { default: "none", [media.phone]: "flex" }, marginLeft: -4, marginRight: space["--space-4"] },
});
