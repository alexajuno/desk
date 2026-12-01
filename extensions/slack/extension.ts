// Slack as desk's extension: its connector (slack.ts) brings messages into the Inbox and does there what desk asks of a
// Slack thread, and its gate (gate.ts) says which of the messages pass to the user. A test desk leaves the user's Slack alone, unless DESK_CONNECT says otherwise, as for desk's other
// connectors (the server's config.ts, CONNECT).
import * as desk from "desk";
import * as gate from "./gate.ts";
import * as slack from "./slack.ts";

export function activate(context: desk.ExtensionContext) {
  const source = desk.inbox.registerSource("slack", {
    thread: slack.thread, messages: slack.messages, post: slack.post, react: slack.react, emoji: slack.workspaceEmoji,
    myName: slack.myName, channelOf: slack.channelOf, markRead: slack.markRead,
  });
  context.subscriptions.push(source);
  const told = process.env.DESK_CONNECT;
  if (told ? told !== "1" : context.extensionMode === desk.ExtensionMode.Test) return;
  slack.start(source, context.globalState);
  context.subscriptions.push({ dispose: slack.stop }, gate.start(source));
}
