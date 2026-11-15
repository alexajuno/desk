// A chat's labels, which the pool's rules can match (the server's chats.ts, setLabels): the chip by the folder's in its
// composer shows them, and its menu adds one as name=value and takes one away ("desk will need a mechanism to allow me
// to tag label", the user, 15 Nov). The facts desk gives every session (kind, by, agent, issue, team) are desk's: the
// server refuses them here, and the chip leaves them out.
import { runInAction } from "mobx";
import { reason } from "../api/http";
import { issues, type Chat } from "../store/issues";
import { GLYPH } from "../ui/icons";
import { openMenu, type MenuItem } from "../ui/menu";
import { toast } from "../ui/toast";

const chatOf = (session: string): Chat | undefined => [...issues.chats.values()].find((c) => c.session === session);

// Whether the session is a desk chat, which alone carries labels.
export const labelled = (session: string) => Boolean(chatOf(session));

// The chat's labels, each as its name and value, in the order they were set.
export const labelsOf = (session: string): [string, string][] => Object.entries(chatOf(session)?.labels ?? {});

// Sets each label given, or takes it away with null; false, with desk's reason in a toast, when it refused. The chat's
// row takes the answer at once, before /api/sync brings it, so the menu shows a label ticked off as it goes.
async function change(session: string, labels: Record<string, string | null>): Promise<boolean> {
  const res = await fetch(`/api/chats/${encodeURIComponent(session)}/labels`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ labels }),
  }).catch(() => null);
  if (!res?.ok) {
    toast(res ? await reason(res) : "desk did not answer");
    return false;
  }
  const { labels: now } = (await res.json()) as { labels: Record<string, string> };
  const chat = chatOf(session);
  if (chat) runInAction(() => issues.chats.set(chat.id, { ...chat, labels: Object.keys(now).length ? now : null }));
  return true;
}

// name=value as typed, or null.
function typedLabel(text: string): [string, string] | null {
  const m = /^\s*([^=\s]+)\s*=\s*(\S+)\s*$/.exec(text);
  return m ? [m[1], m[2]] : null;
}

// The chip's menu, as Linear's label picker: a filter on top and the chat's labels ticked, each unticked to take it
// away; typing name=value offers to add it on top, as Linear offers to create the label typed, and Enter adds it.
export function labelMenu(session: string, anchor: Element) {
  const add = (name: string, value: string) => void change(session, { [name]: value });
  openMenu({
    anchor, className: "labels-menu", filter: "input", placeholder: "Add a label, as name=value…",
    empty: "Type name=value to add a label",
    items: (query) => {
      const typed = typedLabel(query), q = query.trim().toLowerCase(), now = labelsOf(session);
      const items: MenuItem[] = now.filter(([k, v]) => !q || `${k}=${v}`.toLowerCase().includes(q) || typed?.[0] === k)
        .map(([k, v]) => ({ label: `${k}=${v}`, icon: GLYPH.label, checked: true, toggle: () => change(session, { [k]: null }),
          run: () => void change(session, { [k]: null }) }));
      if (typed && !now.some(([k, v]) => k === typed[0] && v === typed[1]))
        items.unshift({ label: `Add label “${typed[0]}=${typed[1]}”`, icon: GLYPH.plus, run: () => add(...typed) });
      return items;
    },
    onEnter: (text) => {
      const typed = typedLabel(text);
      if (typed) add(...typed);
      else if (text.trim()) toast("A label is a name and a value, as heavy=yes");
    },
  });
}
