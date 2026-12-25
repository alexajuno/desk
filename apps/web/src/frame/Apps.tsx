import * as stylex from "@stylexjs/stylex";
import { AppSwitch, type SwitchApp } from "luic";
import { media } from "../ui/media.stylex";
import { space } from "../ui/tokens.stylex";

const APPS: SwitchApp[] = [
  { name: "desk", href: "/", mark: "/favicon.svg" },
  { name: "Keeper", href: "/keeper/", mark: "/keeper/icon.svg" },
];

const Switch = ({ xstyle }: { xstyle: stylex.StyleXStyles }) => <AppSwitch apps={APPS} at="desk" title="Switch app  O then A" onPick={(app) => location.assign(app.href)} xstyle={xstyle} />;

export const RailApps = () => <Switch xstyle={s.rail} />;
export const BarApps = () => <Switch xstyle={s.bar} />;

export const openApps = () => [...document.querySelectorAll<HTMLElement>("[data-ui=app-switch]")].find((el) => el.offsetParent)?.click();

const s = stylex.create({
  rail: { position: "absolute", top: 14, left: 10 },
  bar: { display: { default: "none", [media.phone]: "flex" }, marginLeft: -4, marginRight: space["--space-4"] },
});
