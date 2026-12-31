import { toggleDone } from "../agents/acts";
import { rowOfSession } from "../agents/listing";
import { go } from "../app/nav";
import { chatHere, chatView, halfPage } from "../frame/chatKeys";
import { undo, undoList } from "../issues/actions";
import { keyOf } from "../lib/keys";
import { openSearch } from "../search/SearchBox";
import { stepMessage } from "../sessions/ChatNav";
import { commentKey } from "../sessions/Changes";
import { focusComposer, newSession, openSession, sendNowHere } from "../sessions/Dock";
import { ease, glide, LINE } from "../sessions/glide";
import { tabKey } from "../sessions/Half";
import { openLinks } from "../sessions/links";
import { issues } from "../store/issues";
import { ui } from "../store/ui";
import { openNearest } from "../ui/viewer";
import { toast } from "luic";

export function openIssueSession(slug: string) {
  const session = issues.sessionOf(slug);
  if (session) openSession(session);
  else toast("This issue has no session yet.");
}

export const page = () => (document.querySelector(".issue") as HTMLElement | null)?.dataset;
const keyOfRow = (row: HTMLElement) => row.dataset.slug ?? row.dataset.key ?? null;
const focusedRow = () => ui.focused
  ? document.querySelector<HTMLElement>(`.item[data-slug="${CSS.escape(ui.focused)}"], .item[data-key="${CSS.escape(ui.focused)}"]`) : null;
const target = () => focusedRow()?.dataset.slug ?? page()?.slug ?? null;

const rows = () => [...document.querySelectorAll<HTMLElement>(".item")].filter((row) => row.checkVisibility());

function moveFocus(step: number) {
  const all = rows();
  if (!all.length) return;
  const i = all.findIndex((row) => keyOfRow(row) === ui.focused);
  const next = all[Math.max(0, Math.min(all.length - 1, i + step))];
  ui.focus(keyOfRow(next));
  next.scrollIntoView({ block: "nearest" });
}

export function onKey(e: KeyboardEvent) {
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key === "ArrowUp" && page()?.parent) { go(`/issue/${page()!.parent}`); e.preventDefault(); return; }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
    if (keyOf(e) === "Enter" && sendNowHere()) { e.preventDefault(); return; }
    const step = keyOf(e) === "Enter" && [...document.querySelectorAll<HTMLButtonElement>(".issue-acts .step:not(:disabled), .chat-acts .step:not(:disabled), .land-card .step:not(:disabled)")]
      .find((b) => b.checkVisibility());
    if (step) { step.click(); e.preventDefault(); }
    else if (key === "z" && undoList().length) { undo(); e.preventDefault(); }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^[12]$/.test(e.key) && tabKey(Number(e.key))) { e.preventDefault(); return; }
  if (e.key === "{" || e.key === "}") {
    const view = chatView();
    if (view) { stepMessage(view, e.key === "}" ? 1 : -1); e.preventDefault(); return; }
  }

  const focused = focusedRow();
  if (key === "j" || e.key === "ArrowDown" || key === "k" || e.key === "ArrowUp") {
    const down = key === "j" || e.key === "ArrowDown", chat = chatHere();
    if (chat && e.repeat) glide(chat, down ? 1 : -1, key);
    else if (chat) ease(chat, down ? LINE : -LINE, 100);
    else moveFocus(down ? 1 : -1);
    e.preventDefault();
  }
  else if (e.key === "Enter" && focused) {
    e.preventDefault();
    if (focused.dataset.session) openSession(focused.dataset.session);
    else go(focused.getAttribute("href")!);
  }
  else if (e.key === "Enter" && !e.shiftKey && focusComposer()) e.preventDefault();
  else if (key === "c" && !e.shiftKey && commentKey()) e.preventDefault();
  else if (key === "c") {
    void newSession();
    e.preventDefault();
  }
  else if ((key === "u" || key === "d") && !e.shiftKey && halfPage(key === "d" ? 1 : -1)) e.preventDefault();
  else if (key === "s" && !e.shiftKey && toggleDone(rowOfSession(/^\/sessions\/([^/]+)$/.exec(location.pathname)?.[1]))) e.preventDefault();
  else if (key === "f" && !e.shiftKey && openLinks(chatHere())) e.preventDefault();
  else if (key === "v" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && openNearest()) e.preventDefault();
  else if (key === "i") {
    if (!focusComposer() && target()) openIssueSession(target()!);
    e.preventDefault();
  }
  else if (e.key === "/") {
    openSearch();
    e.preventDefault();
  }
  else if (e.key === "Escape") {
    if (!page() && !location.pathname.startsWith("/sessions/")) ui.focus(null);
  }
}
