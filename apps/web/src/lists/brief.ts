// A team's or a project's brief, as the company handbook has it: the description opens on `###` sections (a team's Why,
// Now, Can sleep and Share; a project's Why, Now, Done when and Out of scope), then a line in italics saying whether the
// user confirmed it ("*Confirmed by the user on 2026-11-12.*", "*Draft: the user has not confirmed this brief.*"), then
// whatever else the document holds (a team's Notes and Approved picks). splitBrief cuts the body at the first section
// that is not the brief's, so that the brief shows as a brief and the rest stays an editable document; joinBrief puts
// them back as they were.

export const TEAM_BRIEF = ["Why", "Now", "Can sleep", "Share"];
export const PROJECT_BRIEF = ["Why", "Now", "Done when", "Out of scope"];
const BRIEF = new Set([...TEAM_BRIEF, ...PROJECT_BRIEF]);

export interface Section { title: string; text: string }

export interface Brief {
  intro: string; // what stands before the first section, kept as it is
  sections: Section[];
  status: string | null; // the italic line that closes the brief, without its stars
  draft: boolean;
  rest: string; // from the first section that is not the brief's
}

const HEADING = /^### +(.+?) *$/;
const ITALIC = /^\*([^*].*[^*]|[^*])\*$/;

export function splitBrief(body: string): Brief {
  const lines = body.split("\n");
  const at = lines.findIndex((l) => HEADING.test(l) && BRIEF.has(HEADING.exec(l)![1]));
  if (at < 0) return { intro: "", sections: [], status: null, draft: false, rest: body };
  let end = lines.length;
  for (let i = at; i < lines.length; i++) {
    const m = HEADING.exec(lines[i]);
    if (m && !BRIEF.has(m[1])) { end = i; break; }
  }
  const head = lines.slice(at, end);
  const sections: Section[] = [];
  for (const line of head) {
    const m = HEADING.exec(line);
    if (m) sections.push({ title: m[1], text: "" });
    else if (sections.length) sections[sections.length - 1].text += `${line}\n`;
  }
  // The status line is the last paragraph of the last section, when it is one line in italics.
  let status: string | null = null;
  const last = sections[sections.length - 1];
  const paragraphs = last.text.trimEnd().split("\n");
  const closing = ITALIC.exec(paragraphs[paragraphs.length - 1]);
  if (closing && /confirm|draft/i.test(closing[1]) && (paragraphs.length === 1 || paragraphs[paragraphs.length - 2] === "" || /^(Confirmed|Draft|This brief)/.test(closing[1]))) {
    status = closing[1];
    paragraphs.pop();
    last.text = paragraphs.join("\n");
  }
  for (const s of sections) s.text = s.text.trim();
  return {
    intro: lines.slice(0, at).join("\n"),
    sections,
    status,
    draft: status !== null && !/^confirmed/i.test(status), // "Confirmed ..., as drafted" is a confirmed brief
    rest: lines.slice(end).join("\n"),
  };
}

export function joinBrief(b: Brief): string {
  if (!b.sections.length) return b.rest;
  const parts: string[] = [];
  if (b.intro.trim()) parts.push(b.intro.trimEnd());
  const sections = b.sections.map((s) => `### ${s.title}\n${s.text}`);
  if (b.status !== null) sections[sections.length - 1] += `\n\n*${b.status}*`;
  parts.push(sections.join("\n\n"));
  if (b.rest.trim()) parts.push(b.rest.trimStart());
  return parts.join("\n\n") + "\n";
}
