import { confirm as ask, type ConfirmOptions } from "luic";

export function confirm(options: Omit<ConfirmOptions, "width" | "hook">) {
  ask({ ...options, width: 264, hook: "menu confirm" });
}
