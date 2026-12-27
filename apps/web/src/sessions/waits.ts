import { runInAction } from "mobx";
import { toast } from "luic";
import { postJson, reason } from "../api/http";
import type { LinkedThread } from "../issues/linked";
import { extensions } from "../store/extensions";

export interface Wake { name: string; next: number | null; repeats: boolean; sending: boolean; failed: boolean; message: string }
export interface Waits { follows: LinkedThread[]; wakes: Wake[] }

export const waitsUrl = (session: string) => `/api/page/session/${session}/waits`;

export async function stopWaiting(session: string, what: { follow: string } | { wake: string }): Promise<boolean> {
  const before = extensions.waits, held = before[session];
  const fewer = held && ("follow" in what ? { ...held, follows: held.follows - 1 } : { ...held, wakes: held.wakes - 1 });
  if (fewer) runInAction(() => (extensions.waits = { ...before, [session]: fewer }));
  const during = extensions.waits;
  const res = await postJson(`${waitsUrl(session)}/stop`, what).catch(() => null);
  if (res?.ok) return true;
  if (extensions.waits === during) runInAction(() => (extensions.waits = before));
  toast(res ? await reason(res) : "rein did not answer");
  return false;
}
