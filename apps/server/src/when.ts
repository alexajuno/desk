// Times as rein writes them (ported from rein/app.py): short dates, and ages as Linear's Inbox writes them.
// Times are local, as Python's naive datetimes were.

// "2026-10-16T19:26:20" (or "2026-10-16 19:26:20") read as local time.
const parseLocal = (iso: string) => new Date(iso.replace(" ", "T"));

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// strftime("%b %-d"): "Oct 16".
export const shortDate = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = parseLocal(String(iso));
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
};

// A chat's start as the Chats list writes it, the time before the date so the hour reads apart from the day: "19:26 Oct 16".
export function shortDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = parseLocal(String(iso)), two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getHours())}:${two(d.getMinutes())} ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

// How long ago, as Linear's Inbox writes it: now, 5m, 13h, 3d, 2w.
export function ago(when: Date): string {
  const seconds = (Date.now() - when.getTime()) / 1000;
  for (const [size, unit] of [[604800, "w"], [86400, "d"], [3600, "h"], [60, "m"]] as const)
    if (seconds >= size) return `${Math.floor(seconds / size)}${unit}`;
  return "now";
}
