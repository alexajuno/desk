import { observable, runInAction } from "mobx";
import { reason } from "../api/http";

export interface Model {
  value: string;
  name: string;
  efforts: string[];
  effort: string;
}

export const EFFORTS: [string, string][] = [["low", "Low"], ["medium", "Medium"], ["high", "High"], ["xhigh", "Extra high"], ["max", "Max"]];
export const effortName = (effort: string) => EFFORTS.find(([value]) => value === effort)?.[1] ?? effort;

const listed = observable.box<Model[]>([], { deep: false });
let asking: Promise<Model[]> | null = null;
let saved = 0;

export const modelList = () => listed.get();
const list = (models: Model[]) => runInAction(() => listed.set(models));

export function refreshModels(): Promise<Model[]> {
  const before = saved;
  asking ??= fetch("/api/models").then(async (res) => {
    if (!res.ok) throw new Error(await reason(res));
    const models = (await res.json()) as Model[];
    if (saved === before) list(models);
    return models;
  }).finally(() => (asking = null));
  return asking;
}

export const loadModels = () => (modelList().length ? Promise.resolve(modelList()) : refreshModels());

export function savedEffort(model: string, effort: string) {
  saved++;
  list(modelList().map((m) => (m.value === model ? { ...m, effort } : m)));
}

export interface Context {
  tokens: number;
  max: number;
  percent: number;
  parts?: { name: string; tokens: number }[];
  buffer?: number;
  window?: number;
  compactsAt?: number;
}

export const scale = (c: Context) =>
  c.window ? { window: c.window, compactsAt: c.compactsAt } : { window: c.max, compactsAt: c.buffer ? c.max - c.buffer : undefined };

export const tokens = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : `${n}`);

export interface Runs {
  model: string;
  name: string;
  effort: string;
  efforts?: string[]; // what its model takes
}
