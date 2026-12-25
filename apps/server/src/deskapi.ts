// The module an extension imports as "desk", as one of VS Code's imports "vscode": its API, bound to the extension that
// imports it, which extensions.ts names in this module's address (its resolve hook), so that what it makes is its own.
import { api } from "./extensions.ts";

export const { window, chats, jira, threads, commands, workspace, lm } = api(new URL(import.meta.url).searchParams.get("extension") ?? "");
export {
  Disposable, EventEmitter, ExtensionMode, McpHttpServerDefinition, McpStdioServerDefinition, QuickPickItemKind, StatusBarAlignment, StatusBarItem, ThemeColor, Uri,
  type ChatStart, type Event, type ExtensionContext, type McpServerDefinition, type McpServerDefinitionProvider, type Memento, type PageAnswer, type PageProvider, type PageRequest, type QuickPickItem,
} from "./extensions.ts";
export { Refused as ThreadRefused, type FollowedThread, type Said, type ThreadMessage, type ThreadProvider, type ThreadSummary } from "./threadkinds.ts";
export { type App } from "./apps.ts";
export { type InboxAction, type InboxItem } from "./inboxitems.ts";
export { type CancellationToken, type CustomTextEditorProvider, type TextDocument, type Webview, type WebviewPanel } from "./customeditors.ts";
