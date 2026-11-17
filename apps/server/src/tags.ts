// An issue's tags, which replace Linear's teams and projects in desk ("for a personal workspace, i don't think teams and
// projects are a good idea", the user, 17 Nov): each a key and a value, as project:muse, at most one value a key, so
// that a key filters and groups the Issues list as a property (views.ts) ("tags can come in key:value pair. that
// allowing sth like project:muse, which help with filtering later on", the user, 17 Nov).
import { HttpError } from "./httperror.ts";

export type Tags = Record<string, string>;

const KEY = /^[a-z][a-z0-9_-]*$/;
const VALUE = /^[^\s,:]+$/; // a comma separates a filter's values in the URL (views.ts)

// "key:value" as typed, or null.
export function parse(text: string): [string, string] | null {
  const m = /^\s*([^:\s]+)\s*:\s*(\S+)\s*$/.exec(text);
  return m ? [m[1].toLowerCase(), m[2]] : null;
}

// The tags with each change made: a value sets its key's, replacing the one it had; null takes the key away. Null when
// none are left, as the column keeps an issue with none.
export function changed(tags: Tags | null, changes: Record<string, string | null>): Tags | null {
  const next = { ...tags };
  for (const [key, value] of Object.entries(changes)) {
    if (!KEY.test(key)) throw new HttpError(422, `“${key}” is no tag key: a key is lowercase letters, digits, - and _, as project.`);
    if (value === null || value === "") delete next[key];
    else if (typeof value !== "string" || !VALUE.test(value)) throw new HttpError(422, `“${value}” is no tag value: one word, with no comma or colon, as muse.`);
    else next[key] = value;
  }
  return Object.keys(next).length ? next : null;
}

// What a page or an agent sent as tag changes: {"project": "muse", "epic": null}, or "key:value" to set one and
// "key:" to take one away.
export function changesOf(given: unknown): Record<string, string | null> {
  if (typeof given === "string") {
    const away = /^\s*([^:\s]+)\s*:\s*$/.exec(given);
    if (away) return { [away[1].toLowerCase()]: null };
    const tag = parse(given);
    if (!tag) throw new HttpError(422, `“${given}” is no tag: write it as key:value, as project:muse.`);
    return { [tag[0]]: tag[1] };
  }
  if (typeof given !== "object" || given === null || Array.isArray(given))
    throw new HttpError(422, 'tags: keys and values, as {"project": "muse"}, a value null taking one away');
  return given as Record<string, string | null>;
}
