import { toast } from "luic";
import { post, postJson, reason, said } from "../api/http";
import { go } from "../app/nav";
import { setChat } from "../sessions/live";
import { issues } from "../store/issues";
import { reloadPages, ui } from "../store/ui";
import type { AgentRow } from "./listing";

const ENDED = ["done", "dropped"];

export const canFinish = (r: AgentRow | undefined) => Boolean(r) && r!.status !== "running" && !ENDED.includes(r!.status);

async function read(id: string) {
  const res = await postJson("/api/inbox/read", { keys: [id] });
  if (!res.ok) toast(await reason(res));
}

// The chat done by hand, and its reply read. Undo gives back the status it had.
export function finish(r: AgentRow) {
  const was = issues.chatOfSession.get(r.session)?.state;
  if (!canFinish(r) || !was) return;
  if (r.news && r.unread) void read(r.news);
  void setChat(r.session, "state", "done");
  toast(`Done: ${r.title}`, { label: "Undo", run: () => void setChat(r.session, "state", was) });
}

export const reopen = (r: AgentRow) => void setChat(r.session, "state", "running");

export async function startAgent(slug: string) {
  go(`/issue/${slug}`);
  ui.paint(slug, "state", "running");
  try {
    const { msg } = said(await post(`/issue/${slug}/start`));
    if (msg) toast(msg);
    await reloadPages();
  } finally {
    ui.unpaint(slug);
  }
}
