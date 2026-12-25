import * as desk from "desk";
import { Slack } from "./slack.ts";

let slack: Slack | null = null;

export function activate(context: desk.ExtensionContext) {
  const settings = () => desk.workspace.getConfiguration("slack");
  const listens = context.extensionMode !== desk.ExtensionMode.Test || process.env.DESK_CONNECT === "1";
  const running = new Slack({
    setting: (name) => settings().get<string>(name, "").trim(),
    followed: () => desk.threads.followed("slack"),
    add: (message) => desk.threads.add("slack", message),
    state: context.globalState,
    refuse: (why) => new desk.ThreadRefused(why),
  });
  slack = running;
  context.subscriptions.push(desk.threads.registerThreadProvider("slack", running));
  if (!listens) return;
  context.subscriptions.push(
    desk.threads.onDidChangeFollowed(() => running.look()),
    desk.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration("slack")) running.renewed(); }),
  );
  running.start();
}

export async function deactivate() {
  await slack?.stop();
  slack = null;
}
