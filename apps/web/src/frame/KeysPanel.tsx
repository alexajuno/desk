// Keyboard shortcuts, as Linear's panel (templates/keys.html, measured on linear.app on 2026-10-15): a title, a
// search box, then groups of rows, each a name and its keys. In a row's keys, "then" separates the keys of a sequence
// and "or" two ways to the same thing; any other word is a key cap. Ctrl / or the Help menu opens it; typing keeps the
// rows whose name, keys or group name hold every word typed, and hides a group left with none.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState } from "react";
import { fold } from "../lib/desk";
import { ui } from "../store/ui";
import { sx } from "../ui/sx";
import { color, radius, shadow, space, type } from "../ui/tokens.stylex";

const GROUPS: [string, [string, string][]][] = [
  ["General", [["Search, or run a command", "/ or Ctrl K"], ["Create an issue", "C"], ["View keyboard shortcuts", "Ctrl /"], ["Close a panel or menu", "Esc"], ["Undo a delete", "Ctrl Z"]]],
  ["Search", [["Let the issue or chat go, for the app's commands", "Backspace"], ["Take the suggestion", "Tab"], ["Move in the suggestions", "↑ or ↓"], ["Turn key:value into a chip", "Space or Enter"], ["Edit the last chip", "Backspace"], ["Open the result", "Enter"], ["Close the suggestions, then the search", "Esc"]]],
  ["Navigation", [["Go to front door", "G then F"], ["Go to inbox", "G then I"], ["Go to issues", "G then E"], ["Go to chats", "G then C"], ["Go to extensions", "G then X"], ["Open issue", "O then I"], ["Open parent issue", "Ctrl ⇧ ↑"], ["Open settings", "Ctrl ,"]]],
  ["List", [["Move down", "J or ↓"], ["Move up", "K or ↑"], ["Open the issue", "Enter"], ["Collapse or expand the group", "T"], ["Collapse or expand all of them", "Alt Click"], ["Filter", "F"], ["Display options", "Shift V"], ["Switch between list and board", "Ctrl B"]]],
  ["Selection", [["Select the issue", "X or Shift Click"], ["Select up or down", "Shift ↑ or Shift ↓"], ["Select all", "Ctrl A"], ["Change their status", "S"], ["Change their priority", "P"], ["Delete them", "Ctrl Delete"], ["Actions on them", "Right-click"], ["Clear the selection", "Esc"]]],
  ["Issues", [["Next step: Plan, Approve", "Ctrl Enter"], ["Open chat", "I"], ["Open chat, in the Inbox", "Enter"], ["Change status", "S"], ["Change priority", "P"], ["Set due date", "Shift D"], ["Delete the issue", "Ctrl Delete"], ["Actions on a row", "Right-click"], ["Save the title", "Enter"], ["Save the description", "Ctrl Enter"]]],
  ["Chat", [["Type in the chat", "I or Enter"], ["Scroll the chat, before you type", "Space or Shift Space"], ["A few lines down or up, before you type", "J K or ↓ ↑"], ["Half a screen down or up, before you type", "D or U"], ["To the chat’s end, or its start", "Ctrl End or Ctrl Home"], ["The same, as in vim", "Shift G or G then G"], ["Your previous or next message, before you type", "{ }"], ["Open the diagram or image on screen", "V"], ["The previous or next one, opened", "← → or H L"], ["Switch a new chat: Code or Chat", "Shift Tab"], ["Switch a begun chat: Manual or Auto", "Shift Tab"],["Attach a file", "Ctrl U"], ["Start or stop dictating", "Ctrl M"], ["A chat’s tabs: the chat, its changes; an issue’s also the issue", "1 2, 3"], ["The changes’ tab, or back to the chat", "Ctrl ⇧ G"], ["Go to the chat: the one in the middle, the issue’s, or the one you left, on its own tab", "Ctrl ⇧ L"], ["Stash what is typed, or bring it back", "Ctrl S"], ["Leave the composer, for desk's keys", "Esc"], ["Send, or queue while Claude works", "Enter"], ["Send now while Claude works, in the composer or out", "Ctrl Enter"], ["Edit the queued messages", "↑"], ["New line", "Shift Enter"], ["Stop Claude", "Ctrl C"]]],
  ["Chats", [["Move down or up", "J K or ↓ ↑"], ["Open the chat", "Enter"], ["Pin or unpin the chat", "P"], ["Rename the chat", "R"], ["Delete the chat", "Delete or Backspace"]]],
  ["Inbox", [["Mark as read or unread", "U"], ["Mark all as read", "Alt U"], ["Delete the notification", "Backspace"], ["Delete all read", "Shift Backspace"]]],
  ["Sessions", [["New session, from any page", "Ctrl ⇧ O"], ["Switch a new session between code and chat", "Shift Tab"], ["Open the sessions that need you", "G then S"], ["Move in them", "J K or ↓ ↑"], ["Open the chat", "Enter or 1-9"]]],
  ["New issue panel", [["From the title to the description", "Enter"], ["Create the issue", "Ctrl Enter"], ["Close, keeping a draft", "Esc"]]],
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
  const shown = GROUPS.map(([group, rows]) => [group, rows.filter(([label, keys]) => words.every((w) => fold(`${group} ${label}${keys}`).includes(w)))] as const);
  return (
    <aside id="keys" aria-label="Keyboard shortcuts" hidden={!open} {...stylex.props(s.panel, !open && s.gone)}>
      <header {...stylex.props(s.head)}><h1 {...stylex.props(s.title)}>Keyboard Shortcuts</h1>
        <button {...stylex.props(s.round, s.close)} type="button" aria-label="Close" title="Close  Esc" onClick={() => ui.setKeys(false)}>{CROSS(16)}</button></header>
      <form {...sx("keys-search", s.search)} onSubmit={(e) => e.preventDefault()}>
        <svg {...stylex.props(s.glass)} width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path fillRule="evenodd" d="M7 2a5 5 0 0 1 4.03 7.96l2.75 2.76a.75.75 0 1 1-1.06 1.06l-2.76-2.75A5 5 0 1 1 7 2zm0 1.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" /></svg>
        <input {...stylex.props(s.input)} ref={box} type="text" placeholder="Search shortcuts" aria-label="Search shortcuts" autoComplete="off" spellCheck={false} value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") { ui.setKeys(false); e.currentTarget.blur(); } }} />
        <button {...stylex.props(s.round, s.clear, !text && s.gone)} type="button" aria-label="Clear" hidden={!text} onClick={() => { setText(""); box.current?.focus(); }}>{CROSS(12)}</button>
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
  round: {
    justifyContent: "center", padding: 0, borderWidth: 1, borderStyle: "solid", borderColor: "transparent", borderRadius: radius["--radius-pill"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-hover"] }, backgroundPosition: "0 0",
    color: { default: color["--text-3"], ":hover": color["--text-1"] },
  },
  close: { width: 24, height: 24, marginLeft: "auto" },
  search: { position: "relative", marginTop: 0, marginInline: 20, marginBottom: 25 },
  glass: { position: "absolute", left: 14, top: 14, color: color["--text-3"], pointerEvents: "none" },
  input: {
    display: "block", width: "100%", height: 44, boxSizing: "border-box", paddingBlock: space["--space-12"], paddingInline: 36,
    borderWidth: 1, borderStyle: "solid", borderColor: { default: color["--border-3"], ":focus": color["--accent"] },
    borderRadius: radius["--radius-card"], backgroundColor: "transparent", backgroundPosition: "0 0",
    fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "normal", color: color["--text-1"],
    outline: { default: "none", ":focus": `1px solid ${color["--accent"]}` }, outlineOffset: { default: null, ":focus": -1 },
    "::placeholder": { color: color["--text-3"] },
  },
  clear: { position: "absolute", right: 10, top: 10, width: 24, height: 24 },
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
