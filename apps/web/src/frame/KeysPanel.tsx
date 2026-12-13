// Keyboard shortcuts, as Linear's panel (templates/keys.html, measured on linear.app on 2026-10-15): a title, a
// search box, then groups of rows, each a name and its keys. In a row's keys, "then" separates the keys of a sequence
// and "or" two ways to the same thing; any other word is a key cap. Ctrl / or the Help menu opens it; typing keeps the
// rows whose name, keys or group name hold every word typed, and hides a group left with none.
import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState } from "react";
import { fold } from "../lib/desk";
import { ui } from "../store/ui";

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
    <aside id="keys" aria-label="Keyboard shortcuts" hidden={!open}>
      <header><h1>Keyboard Shortcuts</h1>
        <button className="keys-close" type="button" aria-label="Close" title="Close  Esc" onClick={() => ui.setKeys(false)}>{CROSS(16)}</button></header>
      <form className="keys-search" onSubmit={(e) => e.preventDefault()}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path fillRule="evenodd" d="M7 2a5 5 0 0 1 4.03 7.96l2.75 2.76a.75.75 0 1 1-1.06 1.06l-2.76-2.75A5 5 0 1 1 7 2zm0 1.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" /></svg>
        <input ref={box} type="text" placeholder="Search shortcuts" aria-label="Search shortcuts" autoComplete="off" spellCheck={false} value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") { ui.setKeys(false); e.currentTarget.blur(); } }} />
        <button className="keys-clear" type="button" aria-label="Clear" hidden={!text} onClick={() => { setText(""); box.current?.focus(); }}>{CROSS(12)}</button>
      </form>
      <div className="keys-list">
        {shown.map(([group, rows]) => (
          <section key={group} hidden={!rows.length}><h2>{group}</h2>
            {rows.map(([label, keys]) => (
              <div className="key-row" key={label}><span>{label}</span><span className="seq">
                {keys.split(" ").map((key, i) => (key === "then" || key === "or" ? <span className="then" key={i}>{key}</span> : <kbd key={i}>{key}</kbd>))}
              </span></div>
            ))}
          </section>
        ))}
        <p className="keys-none" hidden={shown.some(([, rows]) => rows.length)}>No shortcuts found</p>
      </div>
    </aside>
  );
});
