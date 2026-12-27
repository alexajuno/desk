import { deskPath, go } from "../app/nav";
import { frame } from "../store/frame";
import { issues } from "../store/issues";
import { openMenu, type MenuOptions } from "../ui/menu";
import { deleteChat, pinChat } from "./live";

type At = Pick<MenuOptions, "anchor" | "x" | "y" | "center" | "icon">;

export const pinned = (session: string) => Boolean(frame.data?.pinned.some((c) => c.session === session));
export const pin = (session: string) => void pinChat(session, !pinned(session));

export function renameMenu(title: string, at: At, save: (title: string) => unknown, empty = "Enter saves it") {
  openMenu({
    ...at, filter: "input", className: "folders", query: title, placeholder: "Rename…", items: () => [], empty,
    onEnter: (typed) => save(typed.replace(/\s+/g, " ").trim()),
  });
}

export const deletable = (session: string) => [...issues.chats.values()].some((chat) => !chat.lead && chat.session === session);

export async function removeChat(session: string) {
  if ((await deleteChat(session)) && deskPath() === `/sessions/${session}`) go("/", { replace: true });
}
