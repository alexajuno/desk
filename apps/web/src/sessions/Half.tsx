// A tab of a chat, in the chat's place under its head (store/dock.ts): its Changes, what its session did to code
// (Changes.tsx), and, in an issue's chat, the issue's page (IssueView.tsx). The head's buttons pick it (Dock.tsx,
// ChatHead), and so do their keys: 1 to 3, by their places there, out of a text box, as Linear's project page has for its tabs, and Ctrl ⇧ L and
// Ctrl ⇧ G from the composer too.
import * as stylex from "@stylexjs/stylex";
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { useEffect, type CSSProperties } from "react";
import { dock, type Tab } from "../store/dock";
import { issues } from "../store/issues";
import { IssueView, type IssuePageData } from "../issues/IssueView";
import { openSession } from "./Dock";
import { toast } from "../ui/toast";
import { Scroll } from "../ui/Page";
import { ChangesHalf } from "./Changes";

// The tabs in their order in the head, which their number keys follow; null is the chat.
export const TABS = [null, "issue", "changes"] as const satisfies readonly (Tab | null)[];

// The tabs a chat has: the issue's where it has one, Changes once it has changed code.
export const tabsOf = (issue: boolean, code: boolean) => TABS.filter((tab) => tab === null || (tab === "issue" ? issue : code));

// Whether each chat has changed code, as the server last said.
const coded = observable.map<string, boolean>();

export const hasCode = (session: string) => coded.get(session) ?? dock.tabs[session] === "changes";

// Asked as the chat shows, and again as its tools answer and its turns start and end. Until the first answer, a chat left
// on its Changes stays there.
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

export const Half = observer(function Half({ tab, session, taken, here }: { tab: Tab; session: string; taken: number; here: IssuePageData | null }) {
  return (
    <section aria-label={tab[0].toUpperCase() + tab.slice(1)} style={FILL} {...stylex.props(hs.half)}>
      {tab === "changes" ? <ChangesHalf session={session} taken={taken} />
        : <Scroll><IssueView data={here!} inChat /></Scroll>}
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

// 1 to 3: the tab at that place, the chat taking the keys back for its scroll. False where there is no such tab, so that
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

// Ctrl ⇧ L: the chat's own tab, the reply box taking the cursor. Where no chat is in the middle, as on a new issue's
// page or the Issues list, it opens one: the open issue's chat, else the chat you left; an issue with neither says so.
// False only where there is no chat to go to, so that the key goes on to your browser.
export function showChat(): boolean {
  const here = tabbed(null) ?? (dock.center ? dock.session : null);
  if (here) {
    if (dock.tabs[here]) dock.setTab(here, null);
    focusComposer();
    return true;
  }
  const issue = /^\/issue\/([^/]+)$/.exec(location.pathname)?.[1];
  const slug = issue ? decodeURIComponent(issue) : null;
  const session = (slug && issues.sessionOf(slug)) || dock.session;
  if (session) openSession(session, undefined, true);
  else if (slug) toast("This issue has no session yet.");
  else return false;
  return true;
}

const FILL: CSSProperties = { background: "var(--panel-fill)" };

const hs = stylex.create({
  half: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
});
