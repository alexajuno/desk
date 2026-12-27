import { toast } from "luic";
import { postJson, reason } from "../api/http";
import { setField } from "../issues/actions";
import { issues } from "../store/issues";
import type { AgentRow } from "./listing";

const ENDED = ["done", "dropped"];

export function finishWord(r: AgentRow | undefined): string | null {
  if (!r || r.approve || r.status === "running" || ENDED.includes(r.status)) return null;
  return r.slug ? "Done" : r.unread && !r.waits ? "Mark as read" : null;
}

async function read(id: string) {
  const res = await postJson("/api/inbox/read", { keys: [id] });
  if (!res.ok) toast(await reason(res));
}

export function finish(r: AgentRow) {
  if (!finishWord(r)) return;
  if (r.news && r.unread) void read(r.news);
  const slug = r.slug, was = slug && issues.bySlug.get(slug)?.state;
  if (!slug || !was) return;
  void setField(slug, "state", "done");
  toast(`Done: ${r.title}`, { label: "Undo", run: () => void setField(slug, "state", was) });
}
