import { go } from "../app/nav";
import { chatHere, chatView, halfPage } from "../frame/chatKeys";
import { deleteReadKey, deleteRow, markAllKey, toggleRead } from "../inbox/actions";
import { remove, removeMany, setField, undo, undoList } from "../issues/actions";
import { fieldMenu } from "../issues/menus";
import { selectable, selectAll, selection, selectionField } from "../issues/selection";
import { type Field } from "../lib/desk";
import { keyOf } from "../lib/keys";
import { chatKey } from "../lists/ChatsPage";
import { listView, setView } from "../lists/current";
import { filterMenu } from "../lists/parts";
import { openSearch } from "../search/SearchBox";
import { stepMessage } from "../sessions/ChatNav";
import { commentKey } from "../sessions/Changes";
import { focusComposer, openSession, sendNowHere } from "../sessions/Dock";
import { ease, glide, LINE } from "../sessions/glide";
import { tabKey } from "../sessions/Half";
import { openLinks } from "../sessions/links";
import { issues } from "../store/issues";
import { ui } from "../store/ui";
import { datePicker } from "../ui/datepicker";
import { openNearest } from "../ui/viewer";
import { toast } from "luic";

export function openIssueSession(slug: string) {
  const session = issues.sessionOf(slug);
  if (session) openSession(session, slug);
  else toast("This issue has no session yet.");
}

export const page = () => (document.querySelector(".issue") as HTMLElement | null)?.dataset;
const keyOfRow = (row: HTMLElement) => row.dataset.slug ?? row.dataset.key ?? null;
const focusedRow = () => ui.focused
  ? document.querySelector<HTMLElement>(`.item[data-slug="${CSS.escape(ui.focused)}"], .item[data-key="${CSS.escape(ui.focused)}"]`) : null;
const target = () => focusedRow()?.dataset.slug ?? page()?.slug ?? null;

const rows = () => [...(document.querySelector(".inbox-list") ?? document).querySelectorAll<HTMLElement>(".item")].filter((row) => row.checkVisibility());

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
    else if (chatKey(e)) e.preventDefault();
    else if (key === "z" && undoList().length) { undo(); e.preventDefault(); }
    else if (key === "a" && document.querySelector(".tree .item[data-slug]")) { selectAll(); e.preventDefault(); }
    else if ((e.key === "Delete" || e.key === "Backspace") && ui.selected.size) { removeMany(selection()); e.preventDefault(); }
    else if (key === "b" && listView.view?.layout) { setView({ layout: listView.view.layout === "board" ? "list" : "board" }); e.preventDefault(); }
    else if ((e.key === "Delete" || e.key === "Backspace") && target()) { remove(target()!, page()?.slug ?? null); e.preventDefault(); }
    return;
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "KeyU" && markAllKey()) { e.preventDefault(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (chatKey(e)) { e.preventDefault(); return; }
  if (/^[1-3]$/.test(e.key) && tabKey(Number(e.key))) { e.preventDefault(); return; }
  if (e.key === "{" || e.key === "}") {
    const view = chatView();
    if (view) { stepMessage(view, e.key === "}" ? 1 : -1); e.preventDefault(); return; }
  }

  const focused = focusedRow();
  const opened = key === "enter" && !(e.target as Element).closest?.("button") ? document.querySelector<HTMLElement>(".inbox-row.selected") : null;
  const entered = ui.byMouse ? opened ?? focused : focused ?? opened;
  if (e.shiftKey && (e.key === "ArrowDown" || e.key === "ArrowUp") && selectable(ui.focused)) {
    ui.select([ui.focused!]);
    moveFocus(e.key === "ArrowDown" ? 1 : -1);
    if (selectable(ui.focused)) ui.select([ui.focused!]);
    e.preventDefault();
  }
  else if (key === "j" || e.key === "ArrowDown" || key === "k" || e.key === "ArrowUp") {
    const down = key === "j" || e.key === "ArrowDown", chat = chatHere();
    if (chat && e.repeat) glide(chat, down ? 1 : -1, key);
    else if (chat) ease(chat, down ? LINE : -LINE, 100);
    else {
      moveFocus(down ? 1 : -1);
      const now = focusedRow();
      if (now?.matches(".inbox-list .inbox-row")) go(now.getAttribute("href")!);
    }
    e.preventDefault();
  }
  else if (e.key === "Enter" && entered) {
    e.preventDefault();
    if (entered.dataset.session) openSession(entered.dataset.session);
    else if (entered.matches(".inbox-row[data-slug]") && (entered.matches(".selected") || issues.sessionOf(entered.dataset.slug!)))
      openIssueSession(entered.dataset.slug!);
    else go(entered.getAttribute("href")!);
  }
  else if (e.key === "Enter" && !e.shiftKey && focusComposer()) e.preventDefault();
  else if (key === "c" && !e.shiftKey && commentKey()) e.preventDefault();
  else if (key === "c") {
    ui.openCreator({});
    e.preventDefault();
  }
  else if ((key === "u" || key === "d") && !e.shiftKey && halfPage(key === "d" ? 1 : -1)) e.preventDefault();
  else if (key === "u" && !e.shiftKey && toggleRead()) e.preventDefault();
  else if ((e.key === "Backspace" || e.key === "Delete") && e.shiftKey && deleteReadKey()) e.preventDefault();
  else if ((e.key === "Backspace" || e.key === "Delete") && !e.shiftKey && deleteRow()) e.preventDefault();
  else if (key === "x" && selectable(ui.focused)) { ui.toggleSelect(ui.focused!); e.preventDefault(); }
  else if (key === "f" && !e.shiftKey && openLinks(chatHere())) e.preventDefault();
  else if (key === "f" && !e.shiftKey && document.querySelector(".filter-open")) { filterMenu({ anchor: document.querySelector(".filter-open") }); e.preventDefault(); }
  else if (key === "v" && e.shiftKey && document.querySelector(".display-open")) { listView.setDisplay(!listView.displayOpen); e.preventDefault(); }
  else if (key === "t") {
    const groups = [...document.querySelectorAll<HTMLElement>(".group[data-group]")];
    const group = document.querySelector<HTMLElement>(".group[data-group]:hover") ?? (focused && groups.find((g) => g.nextElementSibling?.contains(focused)));
    group?.querySelector<HTMLElement>(".group-toggle")?.click();
  }
  else if (key === "v" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && openNearest()) e.preventDefault();
  else if (key === "i") {
    if (!focusComposer() && target()) openIssueSession(target()!);
    e.preventDefault();
  }
  else if (key === "d" && e.shiftKey && target()) {
    const slug = target()!, one = issues.bySlug.get(slug);
    const anchor = focused?.querySelector(".icon") ?? [...document.querySelectorAll(".due-pick")].find((el) => el.checkVisibility()) ?? document.querySelector(".issue-acts");
    if (anchor) datePicker({ anchor, title: "Due date", current: one?.due ?? null, kinds: ["day"], time: true, set: (t) => setField(slug, "due", t ?? "") });
    e.preventDefault();
  }
  else if ((key === "s" || key === "p") && ui.selected.size) {
    const field = key === "s" ? "state" : "priority";
    const at = (focused && ui.selected.has(focused.dataset.slug ?? "") && focused.querySelector(`.icon[data-field=${field}]`))
      || document.querySelector(".select-bar");
    selectionField(field, { anchor: at });
    e.preventDefault();
  }
  else if (key === "s" || key === "p") {
    const field: Field = key === "s" ? "state" : "priority";
    const pick = [...document.querySelectorAll<HTMLElement>(`.pick[data-field=${field}]`)].find((el) => el.checkVisibility());
    if (focused?.dataset.slug) {
      const icon = focused.querySelector(`.icon[data-field=${field}]`);
      fieldMenu(focused.dataset.slug!, field, focused.dataset[field]!, { anchor: icon });
    }
    else if (pick) fieldMenu(pick.dataset.slug!, field, pick.dataset[field]!, { anchor: pick });
    e.preventDefault();
  }
  else if (e.key === "/") {
    openSearch();
    e.preventDefault();
  }
  else if (e.key === "Escape") {
    if (document.querySelector(".inbox") && page()) go("/inbox");
    else if (!page() && !location.pathname.startsWith("/sessions/")) ui.focus(null);
  }
}
