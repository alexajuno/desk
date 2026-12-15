import { observable, runInAction } from "mobx";
import { useEffect } from "react";
import { issues, type DiffComment, type DiffThread } from "../store/issues";
import type { ChangesData, FileDiff } from "./Changes";

export type Shown = { added: number; deleted: number; files: FileDiff[] };
type Mock = ChangesData & { picks: Record<string, Shown>; lines: Record<string, string[]>; threads: Omit<DiffThread, "session">[]; comments: DiffComment[] };

const kept = observable.map<string, Mock | null>({}, { deep: false });

async function load(session: string, slug: string | null) {
  const res = slug ? await fetch(`/issue/${slug}/f/review.json`, { cache: "no-store" }).catch(() => null) : null;
  const data = res?.ok ? ((await res.json()) as Mock) : null;
  runInAction(() => {
    kept.set(session, data);
    data?.threads.forEach((t) => issues.diffThreads.set(t.id, { ...t, session }));
    data?.comments.forEach((c) => issues.diffComments.set(c.id, c));
  });
}

export function useChanges(session: string): ChangesData | null | undefined {
  const slug = issues.issueOf(session);
  useEffect(() => void load(session, slug), [session, slug]);
  return kept.get(session);
}

export const rangeOf = (session: string, change: string, from: string, to: string) => kept.get(session)!.picks[`${change}\0${from}\0${to}`];
export const linesOf = (session: string, blob: string) => kept.get(session)?.lines[blob] ?? null;
