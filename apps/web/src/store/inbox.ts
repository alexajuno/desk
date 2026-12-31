// The Inbox's desktop notifications, from its rows (store/synced.ts). An unread row no rein tab had becomes one, unless a
// rein tab has the focus, where the count shows it. The tabs share the rows they last had in localStorage.inboxNotified
// as "<id>:<at>" keys, so one event notifies once; the rows a tab finds when it opens are not news.
//
// No row pops up now (popsUp): they wait unread, counted in the sidebar.
import { reaction } from "mobx";
import { post } from "../api/http";
import { synced, type InboxRow } from "./synced";

// Whether a rein tab has the focus: "1" from its focus until its blur, or until it closes.
addEventListener("focus", () => { localStorage.reinFocus = 1; });
addEventListener("blur", () => { localStorage.reinFocus = 0; });
addEventListener("pagehide", () => { if (document.hasFocus()) localStorage.reinFocus = 0; });

const keyOf = (row: InboxRow) => `${row.id}:${row.at}`;

const FRESH = 15 * 60;

// Whether a new unread row pops up: none does ("turn off notification as promised in the original design", the user,
// 12 Nov). Every row waits unread, counted in the sidebar.
function popsUp(_row: InboxRow, _watched: boolean) {
  return false;
}

let mine: Set<string> | null = null; // the unread rows this tab last had

function notifyNew(rows: InboxRow[]) {
  const keys = rows.map(keyOf);
  const shared = JSON.parse(localStorage.inboxNotified ?? "null");
  const told = new Set<string>(Array.isArray(shared?.keys) ? shared.keys : []); // what another tab took first
  const had = mine ?? new Set(keys);
  mine = new Set(keys);
  localStorage.inboxNotified = JSON.stringify({ at: Date.now(), keys });
  const watched = document.hasFocus() || localStorage.reinFocus === "1";
  if (window.Notification?.permission === "granted")
    for (const row of rows) if (!had.has(keyOf(row)) && !told.has(keyOf(row)) && popsUp(row, watched)) notify(row);
}

// The notification reads as the Inbox's row: the chat's title, then what it did, or its agent. A newer one
// for the same chat takes the older's place. A click opens it in the Inbox and asks rein to bring this window forward, since Hyprland leaves the page's own window.focus()
// unanswered.
function notify(row: InboxRow) {
  const body = `${row.agent ?? "Chat"} ${row.says}`;
  const note = new Notification(row.title, { body, tag: row.slug });
  note.onclick = () => {
    note.close();
    window.focus();
    post("/raise", { title: document.title });
    location.href = `/inbox?i=${encodeURIComponent(row.slug)}`;
  };
}

// Once the rows first come, each change to the unread ones.
export function startInbox() {
  delete localStorage.inboxSeen; // the rows each browser kept as read until the inbox table: rein keeps that now
  reaction(() => (synced.seq < 0 ? null : synced.unread), (rows) => { if (rows) notifyNew(rows); },
    { equals: (a, b) => (a ?? []).map(keyOf).join(" ") === (b ?? []).map(keyOf).join(" ") });
}
