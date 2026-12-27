// Keyboard shortcuts, as Linear's panel (templates/keys.html, measured on linear.app on 2026-10-15): a title, a
// search box, then groups of rows, each a name and its keys. In a row's keys, "then" separates the keys of a sequence
// and "or" two ways to the same thing; any other word is a key cap. Ctrl / or the Help menu opens it; typing keeps the
// rows whose name, keys or group name hold every word typed, and hides a group left with none.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { IconButton, PanelSearch } from "luic";
import { type AppDef, appAt, type KeyGroup } from "../app/define";
import { seenPage } from "../api/page";
import { fold } from "../lib/desk";
import { vimKeys } from "../lib/keys";
import { ui } from "../store/ui";
import { sx } from "../ui/sx";
import { color, shadow, space, type } from "../ui/tokens.stylex";

const LIST_KEYS: [string, string][] = [["Down or up the list", "↓ or ↑"], ["Actions on the row", "→ or Right-click"]];
const VIM_KEYS: [string, string][] = [["Down or up the list", "J K or ↓ ↑"], ["Half the list down or up", "D or U"], ["The first row, or the last", "G then G or Shift G"], ["Type in the box", "I"], ["Type a new search", "/"], ["Back to the list, then close", "Esc"], ["Actions on the row, and back", "L H or → ←"]];

const groups = (app: AppDef, vim: boolean): KeyGroup[] => [
  ["General", [["Search, or run a command", "/ or Ctrl K"], app.creates, ["View keyboard shortcuts", "Ctrl /"], ["Close a panel or menu", "Esc"], ["Undo a delete", "Ctrl Z"]]],
  ["Agents and search", [["Open the list", "Ctrl K or /"], ["Open the row", "Enter"], ["Show only a project or a status", "Its name, then Tab"], ["Take the filter out", "Backspace"], ["Mark the row done", "Ctrl Enter"], ...(vim ? VIM_KEYS : LIST_KEYS), ["Commands", ">"], ["New session, from any page", "Ctrl ⇧ O"]]],
  ["Navigation", [...app.pages.map((p): [string, string] => [`Go to ${p.name.toLowerCase()}`, p.keys]), ...app.navigation, ["Switch app", "O then A"], ["Switch to the last app", "Ctrl `"], ["Open settings", "Ctrl ,"]]],
  ...app.keys,
  ["Chat", [["Type in the chat", "I or Enter"], ["Scroll the chat, before you type", "Space or Shift Space"], ["A few lines down or up, before you type", "J K or ↓ ↑"], ["Half a screen down or up, before you type", "D or U"], ["To the chat’s end, or its start", "Ctrl End or Ctrl Home"], ["The same, as in vim", "Shift G or G then G"], ["Your previous or next message, before you type", "{ }"], ["Open a link from the chat, before you type", "F"], ["Open the diagram or image on screen", "V"], ["The previous or next one, opened", "← → or H L or K J"], ["Switch a new chat: Code or Chat", "Shift Tab"], ["Switch a begun chat: Manual or Auto", "Shift Tab"],["Attach a file", "Ctrl U"], ["Start or stop dictating", "Ctrl M"], ["Cancel dictating, and what it typed", "Esc"], ["A chat’s tabs: the chat, its changes; an issue’s also the issue", "1 2, 3"], ["The changes’ tab, or back to the chat", "Ctrl ⇧ G"], ["Go to the chat: the one in the middle, the issue’s, or the one you left, on its own tab", "Ctrl ⇧ L"], ["Stash what is typed, or bring it back", "Ctrl S"], ["Leave the composer, for desk's keys", "Esc"], ["Send, or queue while Claude works", "Enter"], ["Send now while Claude works, in the composer or out", "Ctrl Enter"], ["Edit the queued messages", "↑"], ["New line", "Shift Enter"], ["Stop Claude", "Ctrl C"]]],
  ["Menus", [["Filter", "Type"], ["Move", "↑ or ↓"], ["Pick", "Enter or 1-9"], ["Close", "Esc"]]],
];

const CROSS = (size: number) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor"><path d="M2.97 2.97a.75.75 0 0 1 1.06 0L8 6.94l3.97-3.97a.75.75 0 1 1 1.06 1.06L9.06 8l3.97 3.97a.75.75 0 1 1-1.06 1.06L8 9.06l-3.97 3.97a.75.75 0 0 1-1.06-1.06L6.94 8 2.97 4.03a.75.75 0 0 1 0-1.06z" /></svg>
);

export const KeysPanel = observer(function KeysPanel() {
  const [text, setText] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const open = ui.keysOpen;
  useEffect(() => {
    if (open) { setText(""); box.current?.focus(); }
  }, [open]);
  const words = fold(text).split(/\s+/).filter(Boolean);
  const { pathname } = useLocation();
  const vim = vimKeys(seenPage("/api/settings"));
  const shown = groups(appAt(pathname), vim).map(([group, rows]) => [group, rows.filter(([label, keys]) => words.every((w) => fold(`${group} ${label}${keys}`).includes(w)))] as const);
  return (
    <aside id="keys" aria-label="Keyboard shortcuts" hidden={!open} {...stylex.props(s.panel, !open && s.gone)}>
      <header {...stylex.props(s.head)}><h1 {...stylex.props(s.title)}>Keyboard Shortcuts</h1>
        <IconButton size="sm" round xstyle={s.close} type="button" label="Close" title="Close  Esc" onClick={() => ui.setKeys(false)} icon={CROSS(16)} /></header>
      <form {...sx("keys-search", s.search)} onSubmit={(e) => e.preventDefault()}>
        <svg {...stylex.props(s.glass)} width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path fillRule="evenodd" d="M7 2a5 5 0 0 1 4.03 7.96l2.75 2.76a.75.75 0 1 1-1.06 1.06l-2.76-2.75A5 5 0 1 1 7 2zm0 1.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" /></svg>
        <PanelSearch icon={null} ref={box} placeholder="Search shortcuts" aria-label="Search shortcuts" autoComplete="off" spellCheck={false} value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") { ui.setKeys(false); e.currentTarget.blur(); } }} />
        <IconButton size="sm" round xstyle={[s.clear, !text && s.gone]} type="button" label="Clear" title="" hidden={!text} onClick={() => { setText(""); box.current?.focus(); }} icon={CROSS(12)} />
      </form>
      <div {...stylex.props(s.list)}>
        {shown.map(([group, rows]) => (
          <section key={group} hidden={!rows.length} {...stylex.props(s.group, !rows.length && s.gone)}><h2 {...stylex.props(s.name)}>{group}</h2>
            {rows.map(([label, keys]) => (
              <div {...stylex.props(s.row)} key={label}><span>{label}</span><span {...stylex.props(s.seq)}>
                {keys.split(" ").map((key, i) => (key === "then" || key === "or" ? <span {...stylex.props(s.then)} key={i}>{key}</span> : <kbd {...stylex.props(s.kbd)} key={i}>{key}</kbd>))}
              </span></div>
            ))}
          </section>
        ))}
        <p {...stylex.props(s.none)} hidden={shown.some(([, rows]) => rows.length)}>No shortcuts found</p>
      </div>
    </aside>
  );
});

const s = stylex.create({
  panel: {
    position: "fixed", top: 12, right: 12, bottom: 12, zIndex: 30, display: "flex", flexDirection: "column",
    width: 360, maxWidth: "calc(100vw - 24px)", boxSizing: "border-box", overflow: "clip",
    borderWidth: 1, borderStyle: "solid", borderColor: color["--border-2"], borderRadius: 12,
    backgroundColor: color["--bg-pop"], boxShadow: shadow["--shadow-keys"],
  },
  gone: { display: "none" },
  head: {
    display: "flex", alignItems: "center", gap: space["--space-12"],
    paddingTop: 20, paddingInline: 20, paddingBottom: 14,
  },
  title: {
    margin: 0, fontFamily: type["--font"], fontSize: type["--font-size-lg"], fontWeight: type["--weight-semibold"], lineHeight: "23px",
    color: color["--text-1"],
  },
  close: { marginLeft: "auto" },
  search: { position: "relative", marginTop: 0, marginInline: 20, marginBottom: 25 },
  glass: { position: "absolute", left: 14, top: 14, color: color["--text-3"], pointerEvents: "none" },
  clear: { position: "absolute", right: 10, top: 10 },
  list: {
    flex: "1 1 0%", display: "flex", flexDirection: "column", gap: 32, overflow: "auto",
    paddingTop: 0, paddingInline: 20, paddingBottom: 20,
  },
  group: { display: "flex", flexDirection: "column", gap: space["--space-12"] },
  name: {
    margin: 0, fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "16px",
    color: color["--text-1"],
  },
  row: {
    display: "flex", alignItems: "center", justifyContent: "space-between", gap: space["--space-8"], minHeight: 23,
    fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "normal", color: color["--text-3"],
  },
  seq: { display: "inline-flex", alignItems: "center", gap: 3, flex: "none" },
  kbd: {
    boxSizing: "border-box", minWidth: 20, padding: 4, borderWidth: 1, borderStyle: "solid", borderColor: color["--border-2"], borderRadius: 3,
    fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "13.2px",
    color: color["--text-3"], textAlign: "center",
  },
  then: { fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "23px", color: color["--text-3"] },
  none: { margin: 0, fontSize: type["--font-size-sm"], color: color["--text-3"] },
});
