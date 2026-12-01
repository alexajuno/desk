// The module an extension imports as "desk", as one of VS Code's imports "vscode": its API, bound to the extension that
// imports it, which extensions.ts names in this module's address (its resolve hook), so that what it makes is its own.
import { api } from "./extensions.ts";

export const { window, commands, workspace, inbox } = api(new URL(import.meta.url).searchParams.get("extension") ?? "");
export {
  Disposable, ExtensionMode, QuickPickItemKind, StatusBarAlignment, StatusBarItem, ThemeColor,
  type ExtensionContext, type Memento, type QuickPickItem,
} from "./extensions.ts";
export type { InboxMessage, InboxProvider, InboxSource, InboxWaiting, Reaction, Said, Shown } from "./sources.ts";
