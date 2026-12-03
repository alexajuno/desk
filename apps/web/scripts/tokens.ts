import { readFileSync, writeFileSync } from "node:fs";

const dir = new URL("../src/styles/", import.meta.url);
const tokens = JSON.parse(readFileSync(new URL("tokens.json", dir), "utf8")) as Record<string, Record<string, string>>;

const name = (token: string) => token.replace(/^palette\./, "").replace(/^color\.(desk\.)?/, "").replace(/\./g, "-");
const value = (v: string) => v.replace(/\{([^}]+)\}/g, (_, ref: string) => `var(--${name(ref)})`).replace(/#[0-9A-F]{3,8}\b/g, (hex) => hex.toLowerCase());
const declare = (...sets: Record<string, string>[]) => {
  const merged = new Map<string, string>();
  for (const set of sets) for (const [token, v] of Object.entries(set)) merged.set(name(token), value(v));
  return [...merged].map(([key, v]) => `  --${key}: ${v};`);
};

const css = [
  ":root[data-palette=oneui], :root[data-palette=terminal] {",
  ...declare(tokens.palette, tokens.dark, tokens["desk-dark"]),
  "}",
  "",
  ":root[data-palette=oneui][data-theme=light], :root[data-palette=terminal][data-theme=light] {",
  ...declare(tokens.light, tokens["desk-light"]),
  "}",
  "",
].join("\n");

writeFileSync(new URL("tokens.css", dir), css);
