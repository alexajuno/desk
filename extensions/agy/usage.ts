export interface Quota {
  group: string;
  label: string;
  remaining: number;
  used: number;
  resets: string;
}

function clean(raw: string): string {
  return raw
    .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "")
    .split("\n")
    .map((line) => {
      const parts = line.split("\r");
      return parts[parts.length - 1] ?? "";
    })
    .join("\n")
    .trim();
}

export function parseUsage(stdout: string): Quota[] {
  const quotas: Quota[] = [];
  for (const line of clean(stdout).split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || /^quota:?$/i.test(trimmed)) continue;
    const parts = trimmed.split(/\t+|\s{2,}/).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 3) continue;
    const pctIndex = parts.findIndex((p) => /^\d{1,3}%$/.test(p));
    if (pctIndex < 2) continue;
    const pct = Math.max(0, Math.min(100, Number(parts[pctIndex].slice(0, -1))));
    const rawLabel = parts[pctIndex - 1];
    const isRemaining = /remaining/i.test(rawLabel);
    const label = rawLabel.replace(/\s*remaining\s*$/i, "").trim() || rawLabel;
    const remaining = isRemaining ? pct : 100 - pct;
    quotas.push({
      group: parts.slice(0, pctIndex - 1).join(" "),
      label,
      remaining,
      used: 100 - remaining,
      resets: parts.slice(pctIndex + 1).join(" "),
    });
  }
  return quotas;
}
