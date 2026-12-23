export function money(v: number): string {
  const n = Math.abs(v), sign = v < 0 ? "−" : "";
  const trim = (x: number, d: number) => Number(x.toFixed(d)).toLocaleString("en-US");
  if (n >= 1e9) return `${sign}${trim(n / 1e9, n >= 1e10 ? 0 : 1)}B`;
  if (n >= 999_500) return `${sign}${trim(n / 1e6, n >= 1e8 ? 0 : 1)}M`;
  return `${sign}${trim(n / 1e3, 0)}k`;
}
