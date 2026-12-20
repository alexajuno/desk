// Every page's frame (templates/base.html): the sidebar, the panel the page draws into, the chat that takes the middle
// on a page that is one (an issue with a chat, its issue on its tabs, or /sessions/<id>), the corner's session buttons,
// the shortcuts panel, the new issue panel, and the menus and toasts over them. desk's keys and the clicks that act
// across the page live here, as desk.js read them on the document.
import * as stylex from "@stylexjs/stylex";
import { compareStructural, reaction } from "mobx";
import { observer } from "mobx-react-lite";
import { useEffect, useLayoutEffect, type CSSProperties, type ReactNode } from "react";
import { Outlet, useLocation } from "react-router";
import { deskPath, go } from "../app/nav";
import { firstDrawn } from "../app/splash";
import { follow, remove, removeMany, setField, undo, undoList } from "../issues/actions";
import { fieldMenu } from "../issues/menus";
import { selectable, selectAll, selection, SelectionBar, selectionField } from "../issues/selection";
import { listView, setView } from "../lists/current";
import { noteAppPath, SettingsNav } from "../settings/SettingsPage";
import { filterMenu } from "../lists/parts";
import { type Field } from "../lib/desk";
import { keyOf, typing } from "../lib/keys";
import { ui } from "../store/ui";
import { unfoldTo, toggleSection } from "../ui/folds";
import { MenuHost, menus } from "../ui/menu";
import { datePicker } from "../ui/datepicker";
import { ToastHost, toast } from "../ui/toast";
import { VoiceHost } from "../sessions/VoiceHost";
import { closeViewer, openNearest, openPicture, stepViewer, viewerOpen } from "../ui/viewer";
import { commentKey, dropPick } from "../sessions/Changes";
import { arrange, Dock, focusComposer, newSession, openSession, pressMic, sendNowHere } from "../sessions/Dock";
import { ease, glide, jump, letGo, LINE } from "../sessions/glide";
import { stepMessage } from "../sessions/ChatNav";
import { showChat, tabKey, toggleTab } from "../sessions/Half";
import { Catcher } from "../search/catcher";
import { openSearch, search, SearchHost } from "../search/SearchBox";
import { deleteReadKey, deleteRow, markAllKey, toggleRead } from "../inbox/actions";
import { Corner } from "./Corner";
import { Decor } from "./Decor";
import { StatusBar } from "./StatusBar";
import { CreatorHost } from "./Creator";
import { KeysPanel } from "./KeysPanel";
import { noteVisit, openIssue } from "./open";
import { openSessions } from "./sessionList";
import { chatKey } from "../lists/ChatsPage";
import { todoKey } from "../todos/TodosPage";
import { Sidebar } from "./Sidebar";
import { Tabs } from "./Tabs";
import { dock } from "../store/dock";
import { issues } from "../store/issues";
import { life } from "../life/store";
import { toast as say } from "../ui/toast";
import { media } from "../ui/media.stylex";
import { sx } from "../ui/sx";
import { color, motion, part, radius, shadow } from "../ui/tokens.stylex";

// The issue's chat, in the middle; an issue with none yet says so.
function openIssueSession(slug: string) {
  const session = issues.sessionOf(slug);
  if (session) openSession(session, slug);
  else say("This issue has no session yet.");
}

// The chat the page at this address is: an issue's, its issue in its head. A session's own page, /sessions/<id>, is the
// harness's (harness/SessionPage.tsx), not this chat.
function chatOf(pathname: string): { session: string | null; slug: string | null } {
  const issue = /^\/issue\/([^/]+)$/.exec(pathname);
  if (!issue) return { session: null, slug: null };
  const slug = decodeURIComponent(issue[1]);
  return { session: issues.sessionOf(slug) ?? (following?.from === slug ? following.session : null), slug };
}

// The chat in the middle and the issue it works, while a chat is there.
const middle = () => (dock.center && dock.session ? { session: dock.session, issue: issues.issueOf(dock.session) } : null);

// The chat the page last followed, and the address it followed it from, which keeps picking that chat: the router
// fetches the new page before it moves (routes.tsx), and meanwhile the old address names an issue with no chat.
let following: { from: string; session: string } | null = null;

// The page follows the chat you have open, not the issue ("valid", the user, 31 Oct): when that chat's issue changes
// under it, by a new title or a bind (an agent's Accept does both), the address moves with it, else it would name an
// issue with no chat, and the chat would close. A chat that lets its issue go to another one's takeover leaves the page
// on the issue, with its new chat.
function followMiddle(now: ReturnType<typeof middle>, before: ReturnType<typeof middle>) {
  if (!(now?.issue && before?.issue && now.session === before.session && now.issue !== before.issue)) return;
  following = { from: before.issue, session: now.session };
  follow(before.issue, now.issue);
}

// The issue this page shows, on an issue page.
const page = () => (document.querySelector(".issue") as HTMLElement | null)?.dataset;
// The chat the cursor is in, else the chat in the middle: the one J, K, ↑ and ↓ scroll, which leave the Inbox's list its
// own until you click into the chat beside it.
const chatHere = () =>
  (document.activeElement?.closest(".session-view")?.querySelector<HTMLElement>(".dock-scroll") ?? document.querySelector<HTMLElement>(".chat-center .dock .dock-scroll, .harness .dock-scroll"));
// The chat the other scroll keys move: that one, else the one open beside the Inbox's list.
const chatView = () => chatHere() ?? document.querySelector<HTMLElement>(".chat-open .dock-scroll");

function halfPage(by: 1 | -1) {
  const view = chatHere();
  if (view) ease(view, (by * view.clientHeight) / 2, 200);
  return Boolean(view);
}
// A row's key in ui.focused: an issue row's slug, or another row's own key (a session's).
const keyOfRow = (row: HTMLElement) => row.dataset.slug ?? row.dataset.key ?? null;
const focusedRow = () => ui.focused
  ? document.querySelector<HTMLElement>(`.item[data-slug="${CSS.escape(ui.focused)}"], .item[data-key="${CSS.escape(ui.focused)}"]`) : null;
// What S, P, O and Ctrl+Delete act on: the issue row in focus, else the page's issue.
const target = () => focusedRow()?.dataset.slug ?? page()?.slug ?? null;

// The rows J and K move through: in the Inbox, its notifications only, not the open issue's sub-issues; never the
// rows of a collapsed group.
const rows = () => [...(document.querySelector(".inbox-list") ?? document).querySelectorAll<HTMLElement>(".item")].filter((row) => row.checkVisibility());

function moveFocus(step: number) {
  const all = rows();
  if (!all.length) return;
  const i = all.findIndex((row) => keyOfRow(row) === ui.focused);
  const next = all[Math.max(0, Math.min(all.length - 1, i + step))];
  ui.focus(keyOfRow(next));
  next.scrollIntoView({ block: "nearest" });
}

let gPressed = 0, oPressed = 0;

function onKeyDown(e: KeyboardEvent) {
  if (e.key === "Escape" && viewerOpen()) { closeViewer(); return; }
  // ← and →, or vim's h and l, walk the viewer's pictures.
  const by = ({ ArrowLeft: -1, ArrowRight: 1, h: -1, l: 1 } as Record<string, number>)[e.key];
  if (by && viewerOpen() && !e.ctrlKey && !e.metaKey && !e.altKey) { stepViewer(by); e.preventDefault(); return; }
  if (menus.current || search.open || viewerOpen() || ui.editing || ui.creator) return;
  // Ctrl+/ works from a text box too, and Esc closes the shortcuts from their own search box.
  if ((e.ctrlKey || e.metaKey) && e.key === "/") { ui.setKeys(!ui.keysOpen); e.preventDefault(); return; }
  // Linear's Cmd K, from a text box too: the search, with what you can do.
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === "KeyK") { openSearch(); e.preventDefault(); return; }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === "KeyO") { newSession(); e.preventDefault(); return; }
  // The tab of a chat, from its composer too: Ctrl ⇧ G, VS Code's for its changes, its Changes.
  if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.code === "KeyG" && toggleTab("changes")) { e.preventDefault(); return; }
  if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.code === "KeyL" && showChat()) { e.preventDefault(); return; }
  if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.code === "KeyM" && pressMic(e.repeat)) { e.preventDefault(); return; }
  // Ctrl End and Ctrl Home, as in Claude Code: the chat to its end or its start, from its composer too. A reply still
  // coming grows on below it, as it does under the message that asked for it (Dock).
  const view = e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && (e.key === "End" || e.key === "Home") && chatView();
  if (view) { jump(view, e.key === "End" ? view.scrollHeight : 0); e.preventDefault(); return; }
  if (e.key === "Escape" && ui.keysOpen) { ui.setKeys(false); return; }
  if (e.key === "Escape" && listView.displayOpen) { listView.setDisplay(false); return; }
  if (e.key === "Escape" && ui.selected.size && !typing(e.target)) { ui.clearSelection(); return; } // before Esc goes back
  if (e.key === "Escape" && !typing(e.target) && dropPick()) return; // lines picked in a diff, before Esc goes back
  if (typing(e.target)) { if (e.key === "Escape") (e.target as HTMLElement).blur(); return; }
  const key = e.key.toLowerCase();

  // Linear's Ctrl ⇧ ↑: the open issue's parent.
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key === "ArrowUp" && page()?.parent) { go(`/issue/${page()!.parent}`); e.preventDefault(); return; }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
    if (keyOf(e) === "Enter" && sendNowHere()) { e.preventDefault(); return; }
    // The issue's next step, the primary button in the row over its Properties, or at the right of its chat's head: the
    // one on screen, since an issue's page stays hidden under its chat, its own Approve with it.
    const step = keyOf(e) === "Enter" && [...document.querySelectorAll<HTMLButtonElement>(".issue-acts .step:not(:disabled), .chat-acts .step:not(:disabled), .land-card .step:not(:disabled)")]
      .find((b) => b.checkVisibility());
    if (step) { step.click(); e.preventDefault(); }
    // Ctrl ⌫ on the chat in focus, on Chats, deletes it, not the issue open.
    else if (chatKey(e) || todoKey(e)) e.preventDefault();
    else if (key === "z" && undoList().length) { undo(); e.preventDefault(); }
    // Linear's Ctrl A: the whole list on screen, filtered as it is.
    else if (key === "a" && document.querySelector(".tree .item[data-slug]")) { selectAll(); e.preventDefault(); }
    else if ((e.key === "Delete" || e.key === "Backspace") && ui.selected.size) { removeMany(selection()); e.preventDefault(); }
    else if (e.key === ",") { go("/settings"); e.preventDefault(); } // the usual key for an app's settings
    // Linear's Ctrl B: the list as a board, and back.
    else if (key === "b" && listView.view?.layout) { setView({ layout: listView.view.layout === "board" ? "list" : "board" }); e.preventDefault(); }
    else if ((e.key === "Delete" || e.key === "Backspace") && target()) { remove(target()!, page()?.slug ?? null); e.preventDefault(); }
    return;
  }
  // Linear's Alt U in the Inbox: every notification read. The key, not the letter, which Alt may change.
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "KeyU" && markAllKey()) { e.preventDefault(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  // Vim's Shift G: the chat to its end, as Ctrl End; G alone starts G then a key.
  const end = key === "g" && e.shiftKey && chatView();
  if (end) { gPressed = 0; jump(end, end.scrollHeight); return; }
  if (gPressed && Date.now() - gPressed < 1500) {
    gPressed = 0;
    // Vim's G G: the chat to its start.
    if (key === "g") { const view = chatView(); if (view) jump(view, 0); return; }
    // Linear's G E for Issues, G I for the Inbox, and G C for Chats; G X for Extensions, VS Code's X there.
    if (key === "s") { openSessions(document.querySelector<HTMLElement>(".sessions-open")); e.preventDefault(); return; }
    const to = { e: "/issues", i: "/inbox", t: "/todos", c: "/chats", l: "/life", x: "/extensions" }[key];
    if (to && (to !== "/life" || life.on)) go(to);
    return;
  }
  if (key === "g") { gPressed = Date.now(); return; }
  // Linear's O then I: an issue, from its command menu.
  if (oPressed && Date.now() - oPressed < 1500) {
    oPressed = 0;
    if (key === "i") { openIssue(); e.preventDefault(); }
    return;
  }
  if (key === "o" && !e.shiftKey) { oPressed = Date.now(); return; }
  // P, R and Delete on the chat in focus, on Chats, pin, rename and delete it.
  if (chatKey(e) || todoKey(e)) { e.preventDefault(); return; }
  // 1 to 3: the tabs of an issue's chat, as Linear's project page has them.
  if (/^[1-3]$/.test(e.key) && tabKey(Number(e.key))) { e.preventDefault(); return; }
  // } and {, vim's next and previous paragraph: the chat to your next or previous message (ChatNav.tsx).
  if (e.key === "{" || e.key === "}") {
    const view = chatView();
    if (view) { stepMessage(view, e.key === "}" ? 1 : -1); e.preventDefault(); return; }
  }

  const focused = focusedRow();
  const opened = key === "enter" && !(e.target as Element).closest?.("button") ? document.querySelector<HTMLElement>(".inbox-row.selected") : null;
  const entered = ui.byMouse ? opened ?? focused : focused ?? opened;
  // Linear's Shift ↑ ↓: the selection grows from the row in focus, a row at a time.
  if (e.shiftKey && (e.key === "ArrowDown" || e.key === "ArrowUp") && selectable(ui.focused)) {
    ui.select([ui.focused!]);
    moveFocus(e.key === "ArrowDown" ? 1 : -1);
    if (selectable(ui.focused)) ui.select([ui.focused!]);
    e.preventDefault();
  }
  // J, K, ↑ and ↓ scroll a chat, as Vimium's, a few lines a tap and gliding while held, and move through a list's rows
  // elsewhere.
  else if (key === "j" || e.key === "ArrowDown" || key === "k" || e.key === "ArrowUp") {
    const down = key === "j" || e.key === "ArrowDown", chat = chatHere();
    if (chat && e.repeat) glide(chat, down ? 1 : -1, key);
    else if (chat) ease(chat, down ? LINE : -LINE, 100);
    else {
      moveFocus(down ? 1 : -1);
      const now = focusedRow();
      if (now?.matches(".inbox-list .inbox-row, .life-list .item")) go(now.getAttribute("href")!); // Linear's Inbox opens as you move
    }
    e.preventDefault();
  }
  else if (e.key === "Enter" && entered) {
    e.preventDefault();
    if (entered.dataset.session) openSession(entered.dataset.session);
    // In the Inbox, Enter goes into the issue's chat at once, open beside the list or not ("enter open the chat
    // directly", the user, 28 Oct). An issue with no chat yet opens beside the list, and once open says it has none.
    else if (entered.matches(".inbox-row[data-slug]") && (entered.matches(".selected") || issues.sessionOf(entered.dataset.slug!)))
      openIssueSession(entered.dataset.slug!);
    else go(entered.getAttribute("href")!);
  }
  // Enter in a chat opened to read goes into its composer, as I does.
  else if (e.key === "Enter" && !e.shiftKey && focusComposer()) e.preventDefault(); // so the Enter is not typed in
  // C on a line of a chat's Changes picks it and opens the box under it, to comment on it in the chat (Changes.tsx).
  else if (key === "c" && !e.shiftKey && commentKey()) e.preventDefault();
  else if (key === "b" && !e.shiftKey && life.on) { openSearch(undefined, { life: "buy" }); e.preventDefault(); }
  else if (key === "l" && !e.shiftKey && life.on && location.pathname.startsWith("/life")) { openSearch(undefined, { life: "hours" }); e.preventDefault(); }
  else if (key === "q" && !e.shiftKey) { openSearch(undefined, { todo: true }); e.preventDefault(); }
  // C files a new issue.
  else if (key === "c") {
    ui.openCreator({});
    e.preventDefault();
  }
  else if ((key === "u" || key === "d") && !e.shiftKey && halfPage(key === "d" ? 1 : -1)) e.preventDefault();
  // Linear's Inbox keys: U marks the notification read or unread, Backspace deletes it, Shift Backspace every read one.
  else if (key === "u" && !e.shiftKey && toggleRead()) e.preventDefault();
  else if ((e.key === "Backspace" || e.key === "Delete") && e.shiftKey && deleteReadKey()) e.preventDefault();
  else if ((e.key === "Backspace" || e.key === "Delete") && !e.shiftKey && deleteRow()) e.preventDefault();
  else if (key === "x" && selectable(ui.focused)) { ui.toggleSelect(ui.focused!); e.preventDefault(); }
  // Linear's F and Shift+V (linear.app/docs/filters, linear.app/docs/display-options).
  else if (key === "f" && !e.shiftKey && document.querySelector(".filter-open")) { filterMenu({ anchor: document.querySelector(".filter-open") }); e.preventDefault(); }
  else if (key === "v" && e.shiftKey && document.querySelector(".display-open")) { listView.setDisplay(!listView.displayOpen); e.preventDefault(); }
  // T folds the group under the mouse, or the focused row's.
  else if (key === "t") {
    const groups = [...document.querySelectorAll<HTMLElement>(".group[data-group]")];
    const group = document.querySelector<HTMLElement>(".group[data-group]:hover") ?? (focused && groups.find((g) => g.nextElementSibling?.contains(focused)));
    group?.querySelector<HTMLElement>(".group-toggle")?.click();
  }
  // V: the diagram or image on screen, full screen; ← and →, or h and l, walk the rest (viewer.ts).
  else if (key === "v" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && openNearest()) e.preventDefault();
  // I, as vim's insert: back into the chat's composer, or, where no chat is open, the issue's chat, opened to read as its
  // Open chat button opens it; an issue with no session says so. O is Linear's, the first key of O then I.
  else if (key === "i") {
    if (!focusComposer() && target()) openIssueSession(target()!);
    e.preventDefault(); // so the i is not typed into the composer it lands in
  }
  // Linear's Shift D: the due date of the issue in focus or open.
  else if (key === "d" && e.shiftKey && target()) {
    const slug = target()!, one = issues.bySlug.get(slug);
    const anchor = focused?.querySelector(".icon") ?? [...document.querySelectorAll(".due-pick")].find((el) => el.checkVisibility()) ?? document.querySelector(".issue-acts");
    if (anchor) datePicker({ anchor, title: "Due date", current: one?.due ?? null, kinds: ["day"], time: true, set: (t) => setField(slug, "due", t ?? "") });
    e.preventDefault();
  }
  else if ((key === "s" || key === "p") && ui.selected.size) {
    // With a selection, S and P change every selected issue, from the menu at the row in focus or at the bar.
    const field = key === "s" ? "state" : "priority";
    const at = (focused && ui.selected.has(focused.dataset.slug ?? "") && focused.querySelector(`.icon[data-field=${field}]`))
      || document.querySelector(".select-bar");
    selectionField(field, { anchor: at });
    e.preventDefault();
  }
  else if (key === "s" || key === "p") {
    const field: Field = key === "s" ? "state" : "priority";
    // The issue's status and priority sit in its Properties column or, in a narrow Inbox pane, in its chips.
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
    else if (!page() && !location.pathname.startsWith("/sessions/")) ui.focus(null); // on an issue or a chat Esc has nothing left to close, so it stays
  }
}

// A held J, K, ↑ or ↓ glides the chat until let go, or until the window loses the keys, whose keyup it would not hear.
const onKeyUp = (e: KeyboardEvent) => letGo(e.key.toLowerCase());
const onBlur = () => letGo();

function onClick(e: MouseEvent) {
  const t = e.target as Element;
  if (t.closest(".menu")) return;
  if (e.defaultPrevented) return;
  const hash = t.closest<HTMLAnchorElement>('a[href^="#"]');
  if (hash) unfoldTo(document.getElementById(decodeURIComponent(hash.hash.slice(1))));
  const head = t.closest(".sec-head");
  if (head && !t.closest("a, input, textarea, .add-sub") && !getSelection()?.toString()) { toggleSection(head.parentElement as HTMLElement, e.altKey); return; }
  if (openPicture(t)) return;
  // A link in a document the server drew (a plan's /issue/x): inside the app when that page lives here.
  const link = t.closest<HTMLAnchorElement>("a[href]");
  if (link && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0 && !link.target && link.origin === location.origin && !link.hash) {
    const path = link.pathname + link.search;
    if (path !== location.pathname) {
      e.preventDefault();
      go(path);
    }
  }
}

// On an issue page a sub-issue keeps the focus only while the mouse is on it, so S and P off the list act on the issue.
function onMouseMove(e: MouseEvent) {
  if (menus.current) return;
  if (!(e.target as Element).closest?.(".item") && ui.byMouse && page()) ui.focus(null);
}

export const Frame = observer(function Frame() {
  const { pathname, search } = useLocation();
  useEffect(() => noteAppPath(pathname + search), [pathname, search]);
  useEffect(() => noteVisit(pathname), [pathname]); // Recent, in O then P and O then I
  useEffect(() => ui.clearSelection(), [pathname]); // a selection belongs to its page's list
  const chat = chatOf(pathname);
  useLayoutEffect(() => arrange(chat.session), [chat.session]);
  // MobX runs it as the change lands, before React draws the frame again with the chat's issue changed.
  useEffect(() => reaction(middle, followMiddle, { equals: compareStructural }), []);
  useEffect(() => firstDrawn(), []); // the splash goes once the parts drawn are whole
  useEffect(() => {
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("click", onClick);
    document.addEventListener("mousemove", onMouseMove);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("click", onClick);
      document.removeEventListener("mousemove", onMouseMove);
    };
  }, []);
  return (
    <>
      <Decor />
      {/* Settings has its own sidebar, as Linear's. */}
      {pathname.startsWith("/settings") ? <SettingsNav /> : <Sidebar />}
      <Panel><Outlet /></Panel>
      <Dock />
      <Catcher />
      <Corner />
      <StatusBar />
      <Tabs />
      <KeysPanel />
      <SelectionBar />
      <CreatorHost />
      <SearchHost />
      <MenuHost />
      <ToastHost />
      <VoiceHost />
    </>
  );
});

export const here = () => deskPath();

const FILL: CSSProperties = { background: "var(--panel-fill)" };

const Panel = observer(function Panel({ children }: { children: ReactNode }) {
  return <div {...sx("panel", f.panel, Boolean(dock.center && dock.session) && f.hidden)} style={FILL}>{children}</div>;
});

const f = stylex.create({
  panel: {
    position: "fixed",
    top: { default: part["--panel-top"], [media.phone]: 0 },
    right: { default: 8, [media.phone]: 0 },
    bottom: { default: "var(--status-bar-h)", [media.phone]: part["--floor"] },
    left: { default: "var(--side-w)", [media.phone]: 0 },
    display: "flex",
    flexDirection: "column",
    borderWidth: { default: "0.5px", [media.phone]: 0 },
    borderStyle: { default: "solid", [media.phone]: "none" },
    borderColor: { default: color["--panel-edge"], [media.phone]: "currentcolor" },
    borderRadius: { default: radius["--radius-panel"], [media.phone]: 0 },
    boxShadow: { default: shadow["--shadow-panel"], [media.phone]: "none" },
    overflow: "hidden",
    transitionProperty: { default: "left", [media.still]: "none" },
    transitionDuration: { default: motion["--duration-move"], [media.still]: "0s" },
    transitionTimingFunction: "ease",
    containerType: "inline-size",
    viewTransitionName: "page",
    "--inbox-list": { default: "min(400px, 50cqw)", "@media (min-width: 901px) and (max-width: 1029px)": "240px" },
  },
  hidden: { display: "none" },
});
