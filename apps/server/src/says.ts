// A word for an issue's session from the company's roles (POST /api/issues/<slug>/say): the chief of staff, a team lead
// or a PO answers the session so that the user need not go to each chat and say go ("i shouldn't have to go to each
// session and say go like that", the user, 12 Nov). It is /chat's way in, with three differences: the sender is a role,
// checked against the issue (a lead for its own team's issues, a PO for its own project's, the chief of staff for any);
// no chat is started, so an issue with no session answers 409; and the call changes nothing in the issue, since the
// session sets its own state, and a desk-push does not count as the user's prompt (host.ts, said).
import * as agents from "./agents.ts";
import * as chats from "./chats.ts";
import type { Issue } from "./issues.ts";
import { HttpError } from "./httperror.ts";
import { fill } from "./prompts.ts";

export type Role = { kind: "chief-of-staff" | "team-lead" | "po"; of: string | null; from: string; who: string };

const FORMS = 'from is one of three forms: "chief-of-staff" (or "chief-of-staff · <subject>"), "team-lead · <team>" or "po · <project>".';
const PARSE = /^(chief-of-staff|team-lead|po)(?:\s*[·•]\s*(.+))?$/i;

// The sender, as the chat shows it: "chief of staff", "team lead of imagenhub", "PO of the-company-in-desk".
export function role(from: string): Role {
  const m = PARSE.exec(from.trim());
  const kind = m?.[1].toLowerCase() as Role["kind"] | undefined, of = m?.[2]?.trim().toLowerCase() ?? null;
  if (!m || !kind || (kind !== "chief-of-staff" && !of)) throw new HttpError(422, `${from ? `"${from}" names no role. ` : "from is required. "}${FORMS}`);
  const who = kind === "chief-of-staff" ? "chief of staff" : kind === "team-lead" ? `team lead of ${of}` : `PO of ${of}`;
  return { kind, of, from: from.trim(), who: who.replace(/["<>\n]/g, " ") };
}

// A lead speaks for its own team's issues, a PO for its own project's, the chief of staff for all.
export function allow(r: Role, i: Issue) {
  if (r.kind === "team-lead" && i.team?.toLowerCase() !== r.of)
    throw new HttpError(403, `${r.who} may only answer an issue of its own team; ${i.slug} is ${i.team ? `in team ${i.team}` : "in no team"}.`);
  if (r.kind === "po" && i.project?.toLowerCase() !== r.of)
    throw new HttpError(403, `${r.who} may only answer an issue of its own project; ${i.slug} is ${i.project ? `in project ${i.project}` : "in no project"}.`);
}

// The chief of staff carries the user's words and their date; a lead or PO sends an answer or a note, which the session
// weighs against the pick the user approved. Either way the user still decides money, scope, a new direction, outside
// people and deleted data.
const ASK = 'Still ask the user, on "review_of": "question", before money, scope, a new direction, messages to outside people or deleted data.';
const CHIEF = "<desk-push from=\"{who}\">\n{note}\n</desk-push>\n\nThe chief of staff sent this to this chat's issue, so that the user need not: it carries the user's own words and their date, so take it as the user's answer, and carry on with the work as the rules above say. " +
  `${ASK} The call changed nothing in the issue: its state is yours to set, as you end this turn.`;
const ROLE = "<desk-push from=\"{who}\">\n{note}\n</desk-push>\n\nThe {who} sent you this, for this chat's issue: an answer or a note, not the user's word. Weigh it against the pick the user approved, and carry on when it fits. " +
  `${ASK} The call changed nothing in the issue: its state is yours to set, as you end this turn.`;

// The session takes it now, or after its turn when it is at work (the host holds a message to a session at work).
export async function say(i: Issue, r: Role, note: string): Promise<{ chat: string; session: string; taken: "now" | "after its turn"; actor: string; url: string }> {
  const chat = chats.ofIssue(i.slug);
  if (!chat) throw new HttpError(409, `${i.slug} has no session: ${r.who} answers a session, and starts none. Start the issue first (POST /api/issues/${i.slug}/start), or hand work to a chat with POST /api/issues/${i.slug}/chat.`);
  const busy = (await agents.liveRow(chat.session, true)).status === "busy";
  try {
    await agents.tell(chat.session, fill(r.kind === "chief-of-staff" ? CHIEF : ROLE, { who: r.who, note: note.trim() }));
  } catch (error) {
    throw new HttpError(error instanceof agents.Busy ? 409 : 502, `The message did not reach ${i.slug}'s session: ${(error as Error).message}`);
  }
  console.log(`say ${i.slug} from ${r.from}`); // the actor, until the event log (feat/agent-chats) records it
  return { chat: chat.id, session: chat.session, taken: busy ? "after its turn" : "now", actor: r.from, url: `/issue/${i.slug}` };
}
