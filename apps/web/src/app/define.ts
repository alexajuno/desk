import type { ReactNode } from "react";

export interface Action { id: string; icon: ReactNode; label: string; also?: string; hint?: string; says?: string; group?: string; short?: string; run: () => unknown }
export type KeyGroup = [string, [string, string][]];
