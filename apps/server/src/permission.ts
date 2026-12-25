import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function startingMode(file = join(homedir(), ".claude", "settings.json")): "auto" | undefined {
  try {
    const set = (JSON.parse(readFileSync(file, "utf8")) as { permissions?: { defaultMode?: unknown } }).permissions?.defaultMode;
    return set ? undefined : "auto";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "auto" : undefined;
  }
}
