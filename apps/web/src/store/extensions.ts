// What the extensions show in the window, as desk's server sends it over the sync (the server's extensions.ts): their
// status bar items, which the bar draws (frame/StatusBar.tsx), and the commands the running ones contribute, which the
// command menu lists (search/actions.tsx). A command runs on the server, step by step: each quick pick it opens comes
// back as an answer, which the command menu shows, and the pick goes back to run it on.
import { action, makeObservable, observableRef } from "mobx";
import { postJson, reason } from "../api/http";
import { openMenu, type MenuItem } from "../ui/menu";
import { toast, type SwitchApp } from "luic";
import { apps } from "./apps";

export interface BarItem {
  id: string;
  left: boolean; // VS Code's StatusBarAlignment.Left: at the bar's left
  name: string | null; // drawn first, a step brighter, as every item leads with what it is
  text: string; // VS Code's, whose $(ring-<percent>) is a ring
  tooltip: string | null;
  tone: "warning" | "danger" | null;
  command: string | null;
}

export interface Command {
  command: string;
  title: string; // "Category: Title", as VS Code's palette names it
}

export interface QuickPickItem {
  label: string;
  kind?: number; // -1, VS Code's QuickPickItemKind.Separator: a heading over the items after it
  description?: string;
  detail?: string;
  picked?: boolean;
}

interface Step {
  toasts: string[];
  ask?: { id: string; placeholder: string | null; items: QuickPickItem[] };
  error?: string;
}

export interface ExtensionPage { id: string; title: string }

export interface Waiting { follows: number; wakes: number; next: number | null }

export interface Shown {
  bar: BarItem[];
  commands: Command[];
  pages: ExtensionPage[];
  apps?: SwitchApp[];
  waits?: Record<string, Waiting>;
}

class Extensions {
  bar: BarItem[] = [];
  commands: Command[] = [];
  pages: ExtensionPage[] = [];
  waits: Record<string, Waiting> = {};

  constructor() {
    makeObservable(this, { bar: observableRef, commands: observableRef, pages: observableRef, waits: observableRef, take: action });
  }

  take(message: Shown) {
    if (message.apps) apps.take(message.apps);
    this.bar = message.bar;
    this.commands = message.commands;
    this.pages = message.pages;
    this.waits = message.waits ?? {};
  }
}

export const extensions = new Extensions();

// An item's statuses, which its text parts with two spaces, each drawn apart as the bar's chip spaces them.
export const statuses = (text: string) => text.split(/\s{2,}/).filter(Boolean);

// Run a command as the server's extension has it, showing what it says and each quick pick it opens.
export async function runCommand(command: string) {
  let res = await postJson(`/api/commands/${encodeURIComponent(command)}`).catch(() => null);
  for (;;) {
    if (!res?.ok) return void toast(res ? await reason(res) : "desk did not answer");
    const step = (await res.json()) as Step;
    for (const text of step.toasts) toast(text);
    if (step.error) toast(step.error);
    if (!step.ask) return;
    const pick = await quickPick(step.ask.placeholder, step.ask.items);
    res = await postJson(`/api/commands/asks/${encodeURIComponent(step.ask.id)}`, { pick }).catch(() => null);
  }
}

// VS Code's quick pick as desk's command menu: centred, with a filter, a separator a heading over the items after it,
// the picked one ticked. Gives the place of the item picked in the list, or null when it closed with none.
function quickPick(placeholder: string | null, items: QuickPickItem[]): Promise<number | null> {
  return new Promise((resolve) => {
    let picked: number | null = null;
    const rows: MenuItem[] = [];
    let group = 0, heading: string | undefined;
    items.forEach((item, at) => {
      if (item.kind === -1) {
        group++;
        heading = item.label || undefined;
        return;
      }
      rows.push({ label: item.label, hint: item.description || undefined, sub: item.detail, current: item.picked, group, heading, run: () => (picked = at) });
    });
    openMenu({
      center: true, filter: "input", className: "command", placeholder: placeholder ?? "", foot: "Select", empty: "No results",
      items: (query) => {
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        return words.length ? rows.filter((r) => words.every((w) => `${r.label} ${r.hint ?? ""}`.toLowerCase().includes(w))).map((r) => ({ ...r, heading: undefined })) : rows;
      },
      onClose: () => queueMicrotask(() => resolve(picked)), // the menu closes, then runs the row picked (ui/menu.tsx, pick)
    });
  });
}
