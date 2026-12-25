// What the issue pages do to an issue, through the server's form routes (app.ts), as desk.js did.
import { post, postJson, reason } from "../api/http";
import { deskPath, go } from "../app/nav";
import type { Field } from "../lib/desk";
import { toast } from "luic";
import { reloadPages, ui } from "../store/ui";
import { issues } from "../store/issues";

type Settable = Field | "title" | "body" | "waiting_on" | "due" | "parent" | "label";

const saves = new Map<string, Promise<Response>>();

// base: for the body, the document the edit started from, so the server keeps what a session wrote meanwhile.
export async function setField(slug: string, field: Settable, value: string, base?: string) {
  if (field === "state" || field === "priority" || field === "waiting_on") ui.paint(slug, field, value);
  const send = () => post(`/issue/${slug}/set`, { field, value, ...(base === undefined ? {} : { base }) });
  const sent = saves.get(slug)?.then(send, send) ?? send();
  saves.set(slug, sent);
  try {
    const res = await sent;
    if (!res.ok) toast(await reason(res));
    else {
      const answer = await res.json();
      autoClosed(answer);
      if (answer.moved?.[slug]) follow(slug, answer.moved[slug]);
    }
    await reloadPages();
  } finally {
    if (saves.get(slug) === sent) {
      saves.delete(slug);
      ui.unpaint(slug);
    }
  }
}

// A new title gave the issue a new slug, and the old one leads nowhere: the page that shows it, as its own page or
// opened beside a list (?i=), moves to the new one. The frame calls it too, as the chat in the middle moves to another
// issue (Frame.tsx).
export function follow(from: string, to: string) {
  const url = new URL(location.href);
  url.pathname = url.pathname.replace(new RegExp(`^/issue/${from}$`), `/issue/${to}`);
  if (url.searchParams.get("i") === from) url.searchParams.set("i", to);
  if (url.href !== location.href) go(url.pathname + url.search + url.hash, { replace: true });
}

// The same field on every issue of a list's selection, saved whole or not at all.
export async function setFields(slugs: string[], field: Settable, value: string) {
  if (field === "state" || field === "priority") for (const slug of slugs) ui.paint(slug, field, value);
  const res = await postJson("/issues/set", { slugs, field, value });
  if (!res.ok) toast(await reason(res));
  else if (!autoClosed(await res.json())) toast(`${slugs.length} issues changed`);
  await reloadPages();
  for (const slug of slugs) ui.unpaint(slug);
  // An issue the change took off the list, such as one dropped, leaves the selection.
  ui.unselect(slugs.filter((slug) => !document.querySelector(`.tree .item[data-slug="${CSS.escape(slug)}"]`)));
}

// Says what Settings › Workflows & automations closed along with a change, if anything.
function autoClosed({ closed }: { closed?: string[] }): boolean {
  if (!closed?.length) return false;
  toast(`Auto-closed ${closed.length} more issue${closed.length > 1 ? "s" : ""}`);
  return true;
}

export async function setFolder(slug: string, folder: string) {
  await post(`/issue/${slug}/folder`, { folder });
  await reloadPages();
}

export async function addLink(slug: string, link: string): Promise<boolean> {
  const res = await postJson(`/api/issues/${slug}/links`, { link });
  if (!res.ok) { toast(await reason(res)); return false; }
  const { moved_from } = (await res.json()) as { moved_from: string | null };
  toast(moved_from ? `Thread added, moved from ${moved_from}` : "Thread added");
  await reloadPages();
  return true;
}

export async function removeLink(slug: string, link: string, url: string) {
  const res = await fetch(`/api/issues/${slug}/links`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ link }) });
  if (res.ok) toast("Thread removed", { label: "Undo", run: () => void addLink(slug, url) });
  else toast(await reason(res));
  await reloadPages();
}

export async function subscribe(chat: string, thread: string, on: boolean): Promise<boolean> {
  const res = await fetch(`/api/chats/${encodeURIComponent(chat)}/threads/subscribed`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ thread, on }) });
  if (!res.ok) toast(`Could not ${on ? "subscribe" : "unsubscribe"}: ${await reason(res)}`);
  await reloadPages();
  return res.ok;
}

export async function copy(text: string, done: string) {
  await toClipboard(text);
  toast(done);
}

export const copyUrl = (slug: string) => copy(`${location.origin}/issue/${issues.idOf(slug) ?? slug}`, "Link copied");

export function copyId(slug: string) {
  const id = issues.idOf(slug) ?? slug;
  return copy(id, `"${id}" copied to clipboard`);
}

export async function toClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const box = Object.assign(document.createElement("textarea"), { value: text });
    document.body.append(box);
    box.select();
    document.execCommand("copy");
    box.remove();
  }
}

// Deleted issues wait in desk's trash; the undo list lives in sessionStorage, so Ctrl+Z still works after you move
// to another page (desk.js keeps the same list, so either undoes the other's delete).
interface Undo {
  slug: string;
  back: string | null;
  to: string | null;
}
export const undoList = (): Undo[] => JSON.parse(sessionStorage.undo ?? "[]");

export async function remove(slug: string, here: string | null) {
  const res = await post(`/issue/${slug}/delete`);
  if (!res.ok) return toast(await reason(res));
  const { deleted, parent } = (await res.json()) as { deleted: string[]; parent: string | null };
  const left = here !== null && deleted.includes(here);
  const to = left ? (parent && !deleted.includes(parent) ? `/issue/${parent}` : "/issues") : null;
  sessionStorage.undo = JSON.stringify([...undoList(), { slug, back: left ? deskPath() : null, to }].slice(-20));
  if (ui.focused && deleted.includes(ui.focused)) ui.focus(null);
  const kids = deleted.length - 1;
  toast(kids ? `Issue and ${kids} sub-issue${kids > 1 ? "s" : ""} deleted` : "Issue deleted", { label: "Undo", kbd: "Ctrl Z", run: undo });
  if (to) go(to, { replace: true });
  else await reloadPages();
}

// A list's selection, each with its sub-issues; Undo brings them all back, Ctrl Z one at a time.
export async function removeMany(slugs: string[]) {
  const gone: string[] = [], undone: Undo[] = [];
  for (const slug of slugs) {
    if (gone.includes(slug)) continue; // went with a selected parent
    const res = await post(`/issue/${slug}/delete`);
    if (!res.ok) { toast(await reason(res)); break; }
    gone.push(...((await res.json()) as { deleted: string[] }).deleted);
    undone.push({ slug, back: null, to: null });
  }
  sessionStorage.undo = JSON.stringify([...undoList(), ...undone].slice(-20));
  ui.clearSelection();
  if (ui.focused && gone.includes(ui.focused)) ui.focus(null);
  if (undone.length) toast(`${gone.length} issues deleted`, { label: "Undo", kbd: "Ctrl Z", run: () => undo(undone.length) });
  await reloadPages();
}

export async function undo(times = 1) {
  let restored = 0, last: Undo | undefined;
  for (let n = 0; n < times; n++) {
    const list = undoList();
    last = list.pop();
    if (!last) break;
    sessionStorage.undo = JSON.stringify(list);
    const res = await post(`/trash/${last.slug}/restore`);
    if (!res.ok) return toast(await reason(res));
    restored++;
  }
  if (!restored || !last) return;
  toast(restored > 1 ? `${restored} issues restored` : "Issue restored");
  if (last.back && deskPath() === last.to) go(last.back, { replace: true });
  else await reloadPages();
}
