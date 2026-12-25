import { createStore, type Store } from "luic";

export type Filter = { not: boolean; values: string[] };
const NONE: Filter = { not: false, values: [] };
export const filters = { time: createStore<Filter>(NONE), money: createStore<Filter>(NONE) };
export const passes = ({ not, values }: Filter, kind: string) => !values.length || values.includes(kind) !== not;
export const clear = (store: Store<Filter>) => store.set(NONE);

export function pick(store: Store<Filter>, value: string) {
  const { not, values } = store.get(), next = values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
  store.set(next.length ? { not, values: next } : NONE);
}

export const asked = ({ not, values }: Filter) => (values.length ? `&line=${values.join(",")}${not ? "&not=1" : ""}` : "");
