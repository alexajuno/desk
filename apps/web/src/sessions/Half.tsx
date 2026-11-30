// A tab of a chat, in the chat's place under its head (store/dock.ts): its Changes, what its session did to code
// (Changes.tsx), and, in an issue's chat, its Progress, the session's task list (issues/Progress.tsx), and the issue's
// page (IssueView.tsx). The head's buttons pick it (Dock.tsx, ChatHead), and so do their keys: 1 to 4 out of a text box,
// as Linear's project page has for its tabs, and Ctrl ⇧ L, Ctrl ⇧ S and Ctrl ⇧ G from the composer too.
import { observer } from "mobx-react-lite";
import type { ReactNode } from "react";
import { dock, type Tab } from "../store/dock";
import { issues } from "../store/issues";
import { IssueView, type IssuePageData } from "../issues/IssueView";
import { openSession } from "./Dock";
import { toast } from "../ui/toast";
import { ChangesHalf } from "./Changes";

// The tabs in their order in the head, which their number keys follow; null is the chat.
export const TABS = [null, "steps", "changes", "issue"] as const satisfies readonly (Tab | null)[];

// The tabs a chat has: Changes in every chat, the others where it has an issue.
export const tabsOf = (issue: boolean) => TABS.filter((tab) => issue || tab === null || tab === "changes");

// list: the issue's steps as Dock.tsx draws them, which alone knows where each was sent in the chat.
export const Half = observer(function Half({ tab, session, taken, here, list }: { tab: Tab; session: string; taken: number; here: IssuePageData | null; list: ReactNode }) {
  return (
    <section className="half" aria-label={tab[0].toUpperCase() + tab.slice(1)}>
      {tab === "changes" ? <ChangesHalf session={session} taken={taken} />
        : tab === "steps" ? list ?? <p className="convo-empty">No steps yet.</p>
        : <div className="scroll"><IssueView data={here!} inChat /></div>}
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

// 1 to 4: the tab at that place, the chat taking the keys back for its scroll. False where there are no tabs, so that
// the key goes on.
export function tabKey(n: number): boolean {
  const tab = TABS[n - 1], session = tab === undefined ? null : tabbed(tab);
  if (!session || tab === undefined) return false;
  dock.setTab(session, tab);
  if (!tab) requestAnimationFrame(() => document.querySelector<HTMLElement>(".dock .dock-scroll, .harness .dock-scroll")?.focus({ preventScroll: true }));
  return true;
}

// Ctrl ⇧ S, and Ctrl ⇧ G, VS Code's for its changes: the chat in the middle on its issue's steps or its Changes, or
// back on the chat from that tab, the reply box taking the cursor. False where it has no such tab, so that the key goes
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
