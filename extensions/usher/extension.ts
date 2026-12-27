import * as desk from "desk";
import { Usher } from "./waits.ts";

let usher: Usher | null = null;

export function activate(context: desk.ExtensionContext) {
  const sandboxed = process.env.USHER_STATE && process.env.XDG_DATA_HOME;
  if (context.extensionMode === desk.ExtensionMode.Test && !sandboxed) return;
  const setting = (name: string) => desk.workspace.getConfiguration("usher").get<string>(name);
  const item = desk.window.createStatusBarItem(desk.StatusBarAlignment.Right);
  item.name = "Usher";
  item.color = new desk.ThemeColor("statusBarItem.warningForeground");
  const changes = new desk.EventEmitter<void>();
  const running = new Usher({
    command: () => setting("command"),
    laterCommand: () => setting("laterCommand"),
    changed: () => {
      changes.fire();
      const { problem } = running.follows.problem ? running.follows : running.wakes;
      if (!problem) return item.hide();
      item.text = problem.missing ? "not set up" : "no answer";
      item.tooltip = `${problem.said}. Its programs are set on the Usher page under Extensions.`;
      item.show();
    },
  });
  usher = running;
  context.subscriptions.push(item, changes,
    desk.chats.registerWaitsProvider({
      onDidChangeWaits: changes.event,
      provideWaits: () => running.waits(),
      unfollow: (link) => running.unfollow(link),
      cancelWake: (name) => running.cancelWake(name),
    }),
    desk.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration("usher")) void running.look(); }));
  void running.look();
}

export function deactivate() {
  usher?.stop();
  usher = null;
}
