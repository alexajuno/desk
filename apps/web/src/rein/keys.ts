import { toggleDone } from "../agents/acts";
import { rowOfSession } from "../agents/listing";
import { chatHere, chatView, halfPage } from "../frame/chatKeys";
import { keyOf } from "../lib/keys";
import { openSearch } from "../search/SearchBox";
import { stepMessage } from "../sessions/ChatNav";
import { commentKey } from "../sessions/Changes";
import { focusComposer, newSession, sendNowHere } from "../sessions/Dock";
import { ease, glide, LINE } from "../sessions/glide";
import { tabKey } from "../sessions/Half";
import { openLinks } from "../sessions/links";
import { openNearest } from "../ui/viewer";

export function onKey(e: KeyboardEvent) {
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
    if (keyOf(e) === "Enter" && sendNowHere()) e.preventDefault();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^[12]$/.test(e.key) && tabKey(Number(e.key))) { e.preventDefault(); return; }
  if (e.key === "{" || e.key === "}") {
    const view = chatView();
    if (view) { stepMessage(view, e.key === "}" ? 1 : -1); e.preventDefault(); return; }
  }

  if (key === "j" || e.key === "ArrowDown" || key === "k" || e.key === "ArrowUp") {
    const down = key === "j" || e.key === "ArrowDown", chat = chatHere();
    if (chat && e.repeat) glide(chat, down ? 1 : -1, key);
    else if (chat) ease(chat, down ? LINE : -LINE, 100);
    e.preventDefault();
  }
  else if (e.key === "Enter" && !e.shiftKey && focusComposer()) e.preventDefault();
  else if (key === "c" && !e.shiftKey && commentKey()) e.preventDefault();
  else if (key === "c") {
    void newSession();
    e.preventDefault();
  }
  else if ((key === "u" || key === "d") && !e.shiftKey && halfPage(key === "d" ? 1 : -1)) e.preventDefault();
  else if (key === "s" && !e.shiftKey && toggleDone(rowOfSession(/^\/sessions\/([^/]+)$/.exec(location.pathname)?.[1]))) e.preventDefault();
  else if (key === "f" && !e.shiftKey && openLinks(chatHere())) e.preventDefault();
  else if (key === "v" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && openNearest()) e.preventDefault();
  else if (key === "i") {
    focusComposer();
    e.preventDefault();
  }
  else if (e.key === "/") {
    openSearch();
    e.preventDefault();
  }
}
