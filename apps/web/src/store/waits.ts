import { observable, runInAction } from "mobx";

export interface Waiting { follows: number; wakes: number; next: number | null }

const held = observable.box<Record<string, Waiting>>({}, { deep: false });

export const waits = () => held.get();
export const takeWaits = (now: Record<string, Waiting>) => runInAction(() => held.set(now));
