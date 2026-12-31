// Every page's frame (templates/base.html): the panel the page draws into, the corner's pill of the chat you left,
// the shortcuts panel, the new issue panel, and the menus and toasts over them. rein's keys and the clicks that act
// across the page live here, as rein.js read them on the document.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, type CSSProperties, type ReactNode } from "react";
import { Outlet, useLocation } from "react-router";
import { reinPath, go } from "../app/nav";
import { onKey, page } from "../rein/keys";
import { chatView } from "./chatKeys";
import { firstDrawn } from "../app/splash";
import { selection, SelectionBar } from "../issues/selection";
import { typing } from "../lib/keys";
import { ui } from "../store/ui";
import { unfoldTo, toggleSection } from "../ui/folds";
import { MenuHost, menuOpen } from "../ui/menu";
import { GLYPH } from "../ui/icons";
import { ToastHost } from "luic";
import { VoiceHost } from "../sessions/VoiceHost";
import { closeViewer, openPicture, stepViewer, viewerOpen } from "../ui/viewer";
import { dropPick } from "../sessions/Changes";
import { newSession, pressMic } from "../sessions/Dock";
import { ease, jump, letGo } from "../sessions/glide";
import { showChat, toggleTab } from "../sessions/Half";
import { pressRunning } from "../sessions/Strip";
import { openSearch, search, SearchHost } from "../search/SearchBox";
import { ChordHost, chordNow, endChord, startChord } from "./Chord";
import { Corner } from "./Corner";
import { CreatorHost } from "./Creator";
import { KeysPanel } from "./KeysPanel";
import { noteVisit } from "./open";
import { media } from "luic/media.stylex";
import { sx } from "../ui/sx";
import { color, motion, part, radius, shadow, space } from "luic/tokens.stylex";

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
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === "KeyO") { newSession(); e.preventDefault(); return; }
  // The tab of a chat, from its composer too: Ctrl ⇧ G, VS Code's for its changes, its Changes.
  if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.code === "KeyG" && toggleTab("changes")) { e.preventDefault(); return; }
  if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.code === "KeyL" && showChat()) { e.preventDefault(); return; }
  if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.code === "KeyM" && pressMic(e.repeat)) { e.preventDefault(); return; }
  if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.code === "KeyB" && pressRunning(e.repeat)) { e.preventDefault(); return; }
  // Ctrl End and Ctrl Home, as in Claude Code: the chat to its end or its start, from its composer too. A reply still
  // coming grows on below it, as it does under the message that asked for it (Dock).
  const view = e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && (e.key === "End" || e.key === "Home") && chatView();
  if (view) { jump(view, e.key === "End" ? view.scrollHeight : 0); e.preventDefault(); return; }
  if (e.key === "Escape" && ui.keysOpen) { ui.setKeys(false); return; }
  if (e.key === "Escape" && ui.selected.size && !typing(e.target)) { ui.clearSelection(); return; } // before Esc goes back
  if (e.key === "Escape" && !typing(e.target) && dropPick()) return; // lines picked in a diff, before Esc goes back
  if (typing(e.target)) { if (e.key === "Escape") (e.target as HTMLElement).blur(); return; }
  const key = e.key.toLowerCase();

  if (e.ctrlKey || e.metaKey || e.altKey) { onKey(e); return; }

  // Vim's Shift G: the chat to its end, as Ctrl End; G alone starts G then a key.
  const end = key === "g" && e.shiftKey && chatView();
  if (end) { jump(end, end.scrollHeight); return; }
  if (chord) {
    const step = chord.steps.find((s) => s.key === key.toUpperCase());
    if (step) { step.run(); e.preventDefault(); }
    return;
  }
  const chat = key === "g" && chatView();
  if (chat) { startChord([{ key: "G", label: "Start of the chat", icon: GLYPH.up, run: () => jump(chat, 0) }]); return; }
  onKey(e);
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

// On an issue page a sub-issue keeps the focus only while the mouse is on it, so I off the list acts on the issue.
function onMouseMove(e: MouseEvent) {
  if (menuOpen()) return;
  if (!(e.target as Element).closest?.(".item") && ui.byMouse && page()) ui.focus(null);
}

export const Frame = observer(function Frame() {
  const { pathname } = useLocation();
  useEffect(() => noteVisit(pathname), [pathname]); // Recent, in Open issue…
  useEffect(() => ui.clearSelection(), [pathname]); // a selection belongs to its page's list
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
      <Panel><Outlet /></Panel>
      <Corner />
      <KeysPanel />
      <ChordHost />
      <SelectionBar />
      <CreatorHost />
      <SearchHost />
      <MenuHost />
      <ToastHost />
      <VoiceHost />
    </>
  );
});

export const here = () => reinPath();

const FILL: CSSProperties = { background: "var(--bg-panel)" };

function Panel({ children }: { children: ReactNode }) {
  return <div {...sx("panel", f.panel)} style={FILL}>{children}</div>;
}

const f = stylex.create({
  panel: {
    position: "fixed",
    top: { default: space["--space-8"], [media.phone]: 0 },
    right: { default: 8, [media.phone]: 0 },
    bottom: { default: "var(--status-bar-h)", [media.phone]: part["--floor"] },
    left: { default: "var(--side-w)", [media.phone]: 0 },
    display: "flex",
    flexDirection: "column",
    borderWidth: { default: "0.5px", [media.phone]: 0 },
    borderStyle: { default: "solid", [media.phone]: "none" },
    borderColor: { default: color["--border-2"], [media.phone]: "currentcolor" },
    borderRadius: { default: radius["--radius-panel"], [media.phone]: 0 },
    boxShadow: { default: shadow["--shadow-panel"], [media.phone]: "none" },
    overflow: "hidden",
    transitionProperty: { default: "left, right", [media.still]: "none" },
    transitionDuration: { default: `${motion["--duration-resize"]}, ${motion["--duration-move"]}`, [media.still]: "0s" },
    transitionTimingFunction: `${motion["--ease-resize"]}, ease`,
    containerType: "inline-size",
    viewTransitionName: "page",
  },
});
