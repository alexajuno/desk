// When a message in a chat was sent, as the chat shows it under the message and on the card of what came in (Came.tsx).

const says = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat([], options);
  return (ms: number) => format.format(ms);
};

export const clock = says({ hour: "2-digit", minute: "2-digit", hour12: false });
export const weekday = says({ weekday: "short" });
const month = says({ month: "short" });
const day = says({ weekday: "long", day: "numeric", month: "long", year: "numeric" });

// When a message was sent: its time today, with its weekday this past week, and with its day and month before:
// 12:07, Thu 12:07, 28 Oct 12:07.
export function sent(ms: number): string {
  const midnight = new Date().setHours(0, 0, 0, 0);
  if (ms >= midnight) return clock(ms);
  if (ms >= midnight - 6 * 86400_000) return `${weekday(ms)} ${clock(ms)}`;
  return `${new Date(ms).getDate()} ${month(ms)} ${clock(ms)}`;
}

// When something is to come, its day left out today: 15:00, Mon 09:00, 1 Jan 08:15.
export function due(ms: number): string {
  const midnight = new Date().setHours(0, 0, 0, 0);
  if (ms < midnight + 86400_000) return clock(ms);
  if (ms < midnight + 7 * 86400_000) return `${weekday(ms)} ${clock(ms)}`;
  return `${new Date(ms).getDate()} ${month(ms)} ${clock(ms)}`;
}

// A moment whole, for a tooltip: Sunday, November 1, 2026, 15:55.
export const whole = (ms: number) => `${day(ms)}, ${clock(ms)}`;
