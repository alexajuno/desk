import type { Notice } from "./notices.ts";

export interface Said {
  who: string;
  at: number;
  text: string;
}

export interface ThreadSummary {
  title: string;
  name: string;
}

export interface ThreadProvider {
  idOf(given: string): string | null;
  linkOf(id: string): string;
  attach(id: string): Promise<string>;
  read(id: string): Promise<Said[]>;
  summarize(id: string): Promise<ThreadSummary>;
}

export interface FollowedThread {
  id: string;
  listen: boolean;
  awake: boolean;
}

export type ThreadMessage = Pick<Notice, "id" | "thread" | "place" | "who" | "text" | "link" | "at"> & { mine?: boolean };

export class Refused extends Error {}

const providers = new Map<string, ThreadProvider>();

export const sourceOf = (id: string) => id.slice(0, id.indexOf(":"));
export const of = (id: string): ThreadProvider | undefined => providers.get(sourceOf(id));

export function register(source: string, provider: ThreadProvider) {
  if (providers.has(source)) throw new Error(`the threads of ${source} already have a provider`);
  providers.set(source, provider);
  return () => {
    if (providers.get(source) === provider) providers.delete(source);
  };
}

export function named(given: string): { id: string; provider: ThreadProvider } | null {
  for (const provider of providers.values()) {
    const id = provider.idOf(given);
    if (id) return { id, provider };
  }
  return null;
}
