// An issue's labels, which replace Linear's teams and projects in desk ("for a personal workspace, i don't think teams and
// projects are a good idea", the user, 17 Nov): each a key and a value, as project:desk, at most one value a key, so
// that a key filters and groups the Issues list as a property (views.ts) ("tags can come in key:value pair. that
// allowing sth like project:muse, which help with filtering later on", the user, 17 Nov). They were tags until the same
// day's evening: "label is a more standardize name in development" (the user); the API still takes tags (api.ts).
import { HttpError } from "./httperror.ts";

export type Labels = Record<string, string>;

const KEY = /^[a-z][a-z0-9_-]*$/;
const VALUE = /^[^\s,:]+$/; // a comma separates a filter's values in the URL (views.ts)

// "key:value" as typed, or null.
export function parse(text: string): [string, string] | null {
  const m = /^\s*([^:\s]+)\s*:\s*(\S+)\s*$/.exec(text);
  return m ? [m[1].toLowerCase(), m[2]] : null;
}

// The labels with each change made: a value sets its key's, replacing the one it had; null takes the key away. Null when
// none are left, as the column keeps an issue with none.
export function changed(labels: Labels | null, changes: Record<string, string | null>): Labels | null {
  const next = { ...labels };
  for (const [key, value] of Object.entries(changes)) {
    if (!KEY.test(key)) throw new HttpError(422, `“${key}” is no label key: a key is lowercase letters, digits, - and _, as project.`);
    if (value === null || value === "") delete next[key];
    else if (typeof value !== "string" || !VALUE.test(value)) throw new HttpError(422, `“${value}” is no label value: one word, with no comma or colon, as desk.`);
    else next[key] = value;
  }
  return Object.keys(next).length ? next : null;
}

// What a page or an agent sent as label changes: {"project": "desk", "epic": null}, or "key:value" to set one and
// "key:" to take one away.
export function changesOf(given: unknown): Record<string, string | null> {
  if (typeof given === "string") {
    const away = /^\s*([^:\s]+)\s*:\s*$/.exec(given);
    if (away) return { [away[1].toLowerCase()]: null };
    const label = parse(given);
    if (!label) throw new HttpError(422, `“${given}” is no label: write it as key:value, as project:desk.`);
    return { [label[0]]: label[1] };
  }
  if (typeof given !== "object" || given === null || Array.isArray(given))
    throw new HttpError(422, 'labels: keys and values, as {"project": "desk"}, a value null taking one away');
  return given as Record<string, string | null>;
}
