// Every page's frame (templates/base.html): the sidebar, the panel the page draws into, the chat that takes the middle
// on a page that is one (an issue with a chat, its issue on its tabs, or /sessions/<id>), the corner's session buttons,
// the shortcuts panel, the new issue panel, and the menus and toasts over them. desk's keys and the clicks that act
// across the page live here, as desk.js read them on the document.
import * as stylex from "@stylexjs/stylex";
import { compareStructural, reaction } from "mobx";
import { observer } from "mobx-react-lite";
import { useEffect, useLayoutEffect, type CSSProperties, type ReactNode } from "react";
import { Outlet, useLocation } from "react-router";
import { appAt } from "../app/define";
import { deskPath, go } from "../app/nav";
import { page } from "../desk/keys";
import { chatView } from "./chatKeys";
import { firstDrawn } from "../app/splash";
import { follow } from "../issues/actions";
import { selection, SelectionBar } from "../issues/selection";
import { listView } from "../lists/current";
import { noteAppPath, SettingsNav } from "../settings/SettingsPage";
import { typing } from "../lib/keys";
import { ui } from "../store/ui";
import { unfoldTo, toggleSection } from "../ui/folds";
import { MenuHost, menuOpen } from "../ui/menu";
import { GLYPH } from "../ui/icons";
import { ToastHost, useStore } from "luic";
import { VoiceHost } from "../sessions/VoiceHost";
import { closeViewer, openPicture, stepViewer, viewerOpen } from "../ui/viewer";
import { dropPick } from "../sessions/Changes";
import { arrange, Dock, newSession, pressMic } from "../sessions/Dock";
import { ease, jump, letGo } from "../sessions/glide";
import { showChat, toggleTab } from "../sessions/Half";
import { Catcher } from "../search/catcher";
import { openSearch, search, SearchHost } from "../search/SearchBox";
import { Aside, asideOpen } from "./Aside";
import { ChordHost, chordNow, endChord, startChord } from "./Chord";
import { Corner } from "./Corner";
import { Decor } from "./Decor";
import { StatusBar } from "./StatusBar";
import { CreatorHost } from "./Creator";
import { KeysPanel } from "./KeysPanel";
import { noteVisit } from "./open";
import { Sidebar } from "./Sidebar";
import { Tabs } from "./Tabs";
import { dock } from "../store/dock";
import { issues } from "../store/issues";
import { appHolding, apps, noteLeft } from "../store/apps";
import { media } from "../ui/media.stylex";
import { sx } from "../ui/sx";
import { color, motion, part, radius, shadow } from "../ui/tokens.stylex";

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

const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta"]);

function onKeyDown(e: KeyboardEvent) {
  const chord = chordNow();
  if (chord) {
    if (e.repeat || MODIFIERS.has(e.key)) return;
    endChord();
    if (e.key === "Escape") return;
  }
  if (e.key === "Escape" && viewerOpen()) { closeViewer(); return; }
  // ← and →, or vim's h and l, walk the viewer's pictures.
  const by = ({ ArrowLeft: -1, ArrowRight: 1, h: -1, l: 1, k: -1, j: 1 } as Record<string, number>)[e.key];
  if (by && viewerOpen() && !e.ctrlKey && !e.metaKey && !e.altKey) { stepViewer(by); e.preventDefault(); return; }
  if (menuOpen() || search.open || viewerOpen() || ui.editing || ui.creator) return;
  // Ctrl+/ works from a text box too, and Esc closes the shortcuts from their own search box.
  if ((e.ctrlKey || e.metaKey) && e.key === "/") { ui.setKeys(!ui.keysOpen); e.preventDefault(); return; }
  // Linear's Cmd K, from a text box too: the search, with what you can do.
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === "KeyK") { openSearch(); e.preventDefault(); return; }
  if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.code === "Backquote") { if (!e.repeat) apps.last(); e.preventDefault(); return; }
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

  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key === ",") { go("/settings"); e.preventDefault(); return; } // the usual key for an app's settings
  if (e.ctrlKey || e.metaKey || e.altKey) { appAt().onKey(e); return; }

  // Vim's Shift G: the chat to its end, as Ctrl End; G alone starts G then a key.
  const end = key === "g" && e.shiftKey && chatView();
  if (end) { jump(end, end.scrollHeight); return; }
  if (chord) {
    const step = chord.steps.find((s) => s.key === key.toUpperCase());
    if (step) { step.run(); e.preventDefault(); }
    return;
  }
  if (key === "g") {
    const chat = chatView();
    startChord("G", chat ? [{ key: "G", label: "Start of the chat", icon: GLYPH.up, run: () => jump(chat, 0) }] : []);
    return;
  }
  if (key === "o" && !e.shiftKey) { startChord("O"); return; }
  appAt().onKey(e);
}

// A held J, K, ↑ or ↓ glides the chat until let go, or until the window loses the keys, whose keyup it would not hear.
const onKeyUp = (e: KeyboardEvent) => letGo(e.key.toLowerCase());
const onBlur = () => { letGo(); endChord(); };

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
  if (menuOpen()) return;
  if (!(e.target as Element).closest?.(".item") && ui.byMouse && page()) ui.focus(null);
}

export const Frame = observer(function Frame() {
  const { pathname, search } = useLocation();
  useEffect(() => noteAppPath(pathname + search), [pathname, search]);
  useEffect(() => noteLeft(pathname + search), [pathname, search]);
  useMark(pathname);
  useEffect(() => noteVisit(pathname), [pathname]); // Recent, in O then P and O then I
  useEffect(() => ui.clearSelection(), [pathname]); // a selection belongs to its page's list
  const chat = chatOf(pathname), { over: Over } = appAt(pathname);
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
      {/^\/(settings|extensions)(\/|$)/.test(pathname) ? <SettingsNav /> : <Sidebar />}
      <Panel><Outlet /></Panel>
      <Aside />
      <Dock />
      <Catcher />
      <Corner />
      <StatusBar />
      <Tabs />
      <KeysPanel />
      <ChordHost />
      <SelectionBar />
      {Over && <Over />}
      <CreatorHost />
      <SearchHost />
      <MenuHost />
      <ToastHost />
      <VoiceHost />
    </>
  );
});

function useMark(pathname: string) {
  const list = useStore(apps.list), { href, mark } = list.length ? appHolding(pathname) : appHolding("/");
  useEffect(() => {
    document.querySelector<HTMLLinkElement>("link[rel=icon]")!.href = mark;
    document.querySelector<HTMLLinkElement>("link[rel=manifest]")!.href = `${href}manifest.webmanifest`;
  }, [href, mark]);
}

export const here = () => deskPath();

const FILL: CSSProperties = { background: "var(--panel-fill)" };

const Panel = observer(function Panel({ children }: { children: ReactNode }) {
  const beside = asideOpen(appAt(useLocation().pathname));
  return <div {...sx("panel", f.panel, beside && f.beside, Boolean(dock.center && dock.session) && f.hidden)} style={FILL}>{children}</div>;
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
    transitionProperty: { default: "left, right", [media.still]: "none" },
    transitionDuration: { default: `${motion["--duration-resize"]}, ${motion["--duration-move"]}`, [media.still]: "0s" },
    transitionTimingFunction: `${motion["--ease-resize"]}, ease`,
    containerType: "inline-size",
    viewTransitionName: "page",
    "--inbox-list": { default: "min(400px, 50cqw)", "@media (min-width: 901px) and (max-width: 1029px)": "240px" },
  },
  hidden: { display: "none" },
  beside: { right: { default: 416, [media.narrow]: 8, [media.phone]: 0 } },
});
