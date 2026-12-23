export function money(v: number): string {
  const n = Math.abs(v), sign = v < 0 ? "−" : "";
  const trim = (x: number, d: number) => Number(x.toFixed(d)).toLocaleString("en-US");
  if (n >= 1e9) return `${sign}${trim(n / 1e9, n >= 1e10 ? 0 : 1)}B`;
  if (n >= 999_500) return `${sign}${trim(n / 1e6, n >= 1e8 ? 0 : 1)}M`;
  return `${sign}${trim(n / 1e3, 0)}k`;
}

export function time(minutes: number): string {
  const all = Math.round(minutes), h = Math.floor(all / 60), m = all % 60;
  return [h ? `${h}h` : "", m ? `${m}m` : ""].filter(Boolean).join(" ") || "0h";
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const named = (key: string) => capital(key.replaceAll("_", " "));
