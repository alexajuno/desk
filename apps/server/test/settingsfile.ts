import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

// Write one name into the settings file and have desk read it, as a hand edit does; undefined takes it out.
export async function edit(name: string, value: unknown) {
  const settings = await import("../src/settings.ts");
  let file: Record<string, unknown> = {};
  try {
    file = JSON.parse(readFileSync(settings.FILE, "utf8"));
  } catch {
    // none yet
  }
  mkdirSync(dirname(settings.FILE), { recursive: true });
  writeFileSync(settings.FILE, JSON.stringify({ ...file, [name]: value }));
  settings.read();
}
