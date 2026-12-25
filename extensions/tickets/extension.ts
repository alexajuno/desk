import * as desk from "desk";
import { Tickets } from "./tickets.ts";

let tickets: Tickets | null = null;

export function activate(context: desk.ExtensionContext) {
  const setting = (name: string) => desk.workspace.getConfiguration().get<string>(name, "");
  const item = desk.window.createStatusBarItem(desk.StatusBarAlignment.Right);
  item.name = "Tickets";
  item.color = new desk.ThemeColor("statusBarItem.warningForeground");
  const running = new Tickets({
    setting: (name) => setting(`tickets.${name}`),
    site: () => setting("jira.site"),
    test: () => context.extensionMode === desk.ExtensionMode.Test,
    search: (jql, changed) => desk.jira.search(jql, changed),
    followed: async () => (await desk.threads.followed("jira")).map((t) => t.id),
    catchUp: (threads) => desk.jira.catchUp(threads),
    busy: (thread) => desk.chats.busy(thread),
    start: (start) => desk.chats.start(start),
    state: context.globalState,
    warn: (warning) => {
      if (!warning) return item.hide();
      item.text = warning.short;
      item.tooltip = warning.fix;
      item.show();
    },
    log: (line) => console.error(line),
  });
  tickets = running;
  context.subscriptions.push(item, desk.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration("tickets") || e.affectsConfiguration("jira")) running.renewed();
  }), desk.jira.onDidReceiveEvents((keys) => running.told(keys)), desk.chats.onDidEndTurn((threads) => running.ended(threads)),
    desk.threads.onDidChangeFollowed(() => running.freed()));
  running.begin();
}

export async function deactivate() {
  await tickets?.stop();
  await tickets?.forget();
  tickets = null;
}
