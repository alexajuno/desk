import { reinPath, go } from "../app/nav";
import type { AgentRow } from "../agents/listing";
import { synced } from "../store/synced";
import { openMenu, type MenuOptions } from "../ui/menu";
import { deleteChat, pinChat, renameChat } from "./live";

// A chat's actions: Pin or Unpin, Rename, typed over its title, where an empty one gives it back Claude Code's, and
// Delete, which takes it out of sight, and its files stay ("removing out of sight is better", the user, 25 Oct).
type At = Pick<MenuOptions, "anchor" | "x" | "y" | "center" | "icon">;
export function chatActions(session: string, row: AgentRow | undefined, pinned: boolean) {
  return {
    pin: () => void pinChat(session, !pinned),
    rename: (at: At) => openMenu({
      ...at, filter: "input", className: "folders", query: row?.title ?? synced.chatOfSession.get(session)?.named ?? "",
      placeholder: "Rename chat…", items: () => [], empty: "Enter saves it; empty gives back its own title",
      onEnter: (typed) => void renameChat(session, typed.replace(/\s+/g, " ").trim()),
    }),
    remove: async () => {
      if ((await deleteChat(session)) && reinPath() === `/sessions/${session}`) go("/", { replace: true });
    },
  };
}
