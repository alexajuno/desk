// A tab of a chat, in the chat's place under its head (store/dock.ts): its Changes, what its session did to code
// (Changes.tsx). The head's buttons pick it (Dock.tsx,
// ChatHead), and so do their keys: 1 and 2, by their places there, out of a text box, as Linear's project page has for its tabs, and Ctrl ⇧ L and
// Ctrl ⇧ G from the composer too.
import * as stylex from "@stylexjs/stylex";
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { useEffect, type CSSProperties } from "react";
import { dock, TABS_ON, type Tab } from "../store/dock";
import { openSession } from "./Dock";
import { ChangesHalf } from "./Changes";

// The tabs in their order in the head, which their number keys follow; null is the chat.
export const TABS = [null, "changes"] as const satisfies readonly (Tab | null)[];

// The tabs a chat has: Changes once it has changed code.
export const tabsOf = (code: boolean) => TABS.filter((tab) => tab === null || code);

const coded = observable.map<string, boolean>();

export const hasCode = (session: string) => coded.get(session) ?? dock.tabs[session] === "changes";

export function useCoded(session: string, shown: boolean, taken: number, working: boolean) {
  useEffect(() => {
    if (!shown) return;
    const wait = setTimeout(() => {
      void fetch(`/api/page/session/${session}/changes/any`, { cache: "no-store" })
        .then(async (res) => {
          if (!res.ok) return;
          const { any } = (await res.json()) as { any: boolean };
          runInAction(() => coded.set(session, any));
        })
        .catch(() => {});
    }, coded.has(session) ? 500 : 0);
    return () => clearTimeout(wait);
  }, [session, shown, taken, working]);
}

export const Half = observer(function Half({ tab, session, taken }: { tab: Tab; session: string; taken: number }) {
  return (
    <section aria-label={tab[0].toUpperCase() + tab.slice(1)} style={FILL} {...stylex.props(hs.half)}>
      <ChangesHalf session={session} taken={taken} />
    </section>
  );
});

// The reply box takes the cursor once the tab has gone: until React has drawn the chat again, the box is display: none,
// and a focus then does nothing.
function focusComposer() {
  const focus = () => document.querySelector<HTMLElement>(".dock .composer-input, .harness .composer-input")?.focus();
  focus();
  requestAnimationFrame(focus);
}

// The chat in the middle, or on its own page, while its head shows the tab.
const tabbed = (tab: Tab | null) =>
  document.querySelector(`:is(.dock, .harness) .head-tabs .half-${tab ?? "chat"}`)?.closest<HTMLElement>(".head-tabs")?.dataset.session ?? null;

// 1 or 2: the tab at that place, the chat taking the keys back for its scroll. False where there is no such tab, so that
// the key goes on.
export function tabKey(n: number): boolean {
  const tab = document.querySelector<HTMLElement>(":is(.dock, .harness) .head-tabs")?.children[n - 1] as HTMLElement | undefined;
  if (!tab) return false;
  tab.click();
  if (n === 1) requestAnimationFrame(() => document.querySelector<HTMLElement>(".dock .dock-scroll, .harness .dock-scroll")?.focus({ preventScroll: true }));
  return true;
}

// Ctrl ⇧ G, VS Code's for its changes: the chat in the middle on its Changes, or back on the chat from that tab, the reply box taking the cursor. False where it has no such tab, so that the key goes
// on to your browser.
export function toggleTab(tab: Tab): boolean {
  const session = tabbed(tab);
  if (!session) return false;
  const open = dock.tabs[session] === tab;
  dock.setTab(session, open ? null : tab);
  if (open) focusComposer();
  return true;
}

// Ctrl ⇧ L: the chat's own tab, the reply box taking the cursor. On a page with no chat, it opens the chat you left.
// False only where there is no chat to go to, so that the key goes on to your browser.
export function showChat(): boolean {
  if (!TABS_ON && document.querySelector(":is(.dock, .harness) .composer-input")) { focusComposer(); return true; }
  const here = tabbed(null);
  if (here) {
    if (dock.tabs[here]) dock.setTab(here, null);
    focusComposer();
    return true;
  }
  if (!dock.session) return false;
  openSession(dock.session, true);
  return true;
}

const FILL: CSSProperties = { background: "var(--bg-panel)" };

const hs = stylex.create({
  half: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
});
