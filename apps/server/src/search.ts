// Search's marks on what it found.

// markupsafe's escape, as the Python marked the words with.
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&#34;").replace(/'/g, "&#39;");

// The text as HTML with the ranges of it marked, for a chat's title and line, which the
// session search marked itself (sessiontext.ts).
export function markRanges(text: string, ranges: [number, number][] = []): string {
  let out = "", at = 0;
  for (const [start, end] of ranges) {
    if (start < at) continue;
    out += escape(text.slice(at, start)) + `<mark>${escape(text.slice(start, end))}</mark>`;
    at = end;
  }
  return out + escape(text.slice(at));
}
