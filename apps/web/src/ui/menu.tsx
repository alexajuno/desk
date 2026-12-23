import * as stylex from "@stylexjs/stylex";
import { closeMenu, MenuBox as PlainBox, MenuHost as PlainHost, menuOpen, openMenu as open, type MenuBoxProps as PlainBoxProps, type MenuItem, type MenuOptions as PlainOptions } from "luic";
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { cloneElement, isValidElement, type ReactNode } from "react";
import { ui } from "../store/ui";
import { join } from "./sx";
import { color, radius, shadow, space } from "./tokens.stylex";

export { closedByPress, closeMenu, MenuCap, MenuEmpty, MenuFoot, MenuFootButton, MenuHeading, MenuItems, MenuList, MenuName, menuOpen, MenuRow, MenuTick, toggled, type MenuItem } from "luic";

export type MenuOptions = Omit<PlainOptions, "command" | "hook" | "width" | "maxHeight" | "xstyle" | "listXstyle"> & {
  className?: string;
  center?: boolean;
};

let shown: string | undefined;

export const menuShows = (word: string) => menuOpen() && words(shown).includes(word);

export function openMenu({ className, center, items, onClose, kbd, ...rest }: MenuOptions) {
  const centred = center && !rest.render;
  const name = centred ? "command" : className;
  const command = words(name).includes("command");
  closeMenu();
  shown = name;
  open({
    ...rest,
    command,
    kbd: centred ? undefined : kbd,
    hook: join("menu", name),
    xstyle: looksOf(name),
    listXstyle: listLooksOf(name),
    items: command ? items : async (query) => (await items(query)).map(tinted),
    onClose: () => { shown = undefined; onClose?.(); },
  });
}

const tinted = (item: MenuItem): MenuItem => {
  const icon = item.icon;
  if (!isValidElement<{ className?: string }>(icon)) return item;
  const glyph = typeof icon.type === "string" && /\bglyph\b/.test(icon.props.className ?? "");
  return glyph ? item : { ...item, icon: <span {...stylex.props(s.untinted)}>{cloneElement(icon)}</span> };
};

const overSearch = observable.box(false);
export const raiseMenus = (on: boolean) => runInAction(() => overSearch.set(on));

export const MenuHost = observer(function MenuHost() {
  return <PlainHost xstyle={overSearch.get() ? s.overSearch : ui.creator ? s.overCreator : null} />;
});

export function MenuBox({ className, xstyle, children, ...rest }: Omit<PlainBoxProps, "hook"> & { className?: string; children?: ReactNode }) {
  return <PlainBox {...rest} hook={join("menu", className)} xstyle={[looksOf(className), xstyle]}>{children}</PlainBox>;
}

export const overCreator = () => (ui.creator ? s.overCreator : null);

const s = stylex.create({
  untinted: { display: "contents", color: color["--text-1"] },
  overCreator: { zIndex: 26 },
  overSearch: { zIndex: 31 },
});

const looks = stylex.create({
  folders: { width: 360 },
  actions: { width: 224 },
  help: { width: 248 },
  wide: { width: 340 },
  sessionList: { zIndex: 16, width: 600, maxWidth: "calc(100vw - 16px)" },
  changesFilter: { width: "min(480px, calc(100vw - 16px))" },
  modelPanel: { width: 232, paddingBottom: 0 },
  contextCard: { width: 320 },
  options: { width: 160 },
  datePick: {
    width: 304,
    paddingBottom: 0,
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-tip"],
    borderRadius: radius["--radius-field"],
    backgroundColor: color["--bg-tip"],
    boxShadow: shadow["--shadow-keys"],
  },
});

const listLooks = stylex.create({
  folders: { maxHeight: 300, overflow: "auto" },
  actions: { paddingTop: space["--space-4"] },
  wide: { maxHeight: 300, overflow: "auto" },
});

const LOOKS: [string, keyof typeof looks][] = [
  ["folders", "folders"], ["actions", "actions"], ["help", "help"], ["wide", "wide"], ["session-list", "sessionList"],
  ["changes-filter", "changesFilter"], ["model-panel", "modelPanel"], ["context-card", "contextCard"], ["options", "options"], ["date-pick", "datePick"],
];
const words = (name?: string) => name?.split(" ") ?? [];
const looksOf = (name?: string): stylex.StyleXStyles => LOOKS.filter(([word]) => words(name).includes(word)).map(([, key]) => looks[key]) as unknown as stylex.StyleXStyles;
const listLooksOf = (name?: string): stylex.StyleXStyles =>
  (["folders", "actions", "wide"] as const).filter((word) => words(name).includes(word)).map((key) => listLooks[key]) as unknown as stylex.StyleXStyles;

