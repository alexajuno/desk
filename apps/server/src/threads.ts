// The threads a chat holds the links of: how each is read whole, and how the id desk gives it is made from a link
// (idOf). A desk that connects to nothing, a test desk, reads none.
import * as github from "./github.ts";
import * as jira from "./jira.ts";
import { CONNECT } from "./config.ts";

export interface Said {
  who: string;
  at: number;
  text: string;
}

export class Refused extends Error {}

export const IS = /^(jira|github|slack):[\w.:-]+$/;

// The thread as it stands where it lives, oldest first; none when desk cannot read it.
export async function whole(thread: string): Promise<Said[]> {
  if (CONNECT) {
    try {
      if (thread.startsWith("github:")) return await github.thread(thread);
      if (thread.startsWith("jira:")) return await jira.thread(thread);
    } catch (e) {
      console.error(`threads: reading a ${thread.split(":")[0]} thread, ${(e as Error).message}`); // its name and text stay out of the log
    }
  }
  return [];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");
const when = (at: number) => {
  const d = new Date(at * 1000);
  return `${MONTHS[d.getMonth()]} ${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

// The thread as Claude reads it: each message under who wrote it and when.
export const asText = (said: Said[]) => said.map((s) => `${s.who}, ${when(s.at)}:\n${s.text.trim()}`).join("\n\n");

// ---- A thread a chat attaches or lets go of (chats.ts, attach), by the chat's own call to desk's API on the user's
// word, such as "minhnt opened another ticket about it, attach that too".

const JIRA_LINK = /^https:\/\/[\w-]+\.atlassian\.net\/(?:jira\/)?browse\/([A-Za-z][A-Za-z0-9]+-\d+)(?:[?#]\S*)?$/; // a ticket's page

// desk's id for the thread given: its id as given, or read from its link: jira:<KEY> for a ticket, and
// github:<owner>:<repo>:<number> for a pull request.
export async function idOf(given: string, attaching: boolean): Promise<string> {
  if (!attaching && given.trim().startsWith("slack:") && IS.test(given.trim())) return given.trim();
  const pull = github.idOf(given.trim());
  if (pull) {
    if (attaching && CONNECT && !(await github.exists(pull))) throw new Refused(`GitHub has no pull request ${github.nameOf(pull)} that gh’s login can read: check the link.`);
    return pull;
  }
  const text = given.trim(), jiraKey = (text.match(JIRA_LINK)?.[1] ?? text.replace(/^jira:/, "")).toUpperCase();
  if (!jira.KEY.test(jiraKey)) throw new Refused("Give a Jira ticket’s browse link or key, a GitHub pull request’s link, or desk’s id for it: jira:<KEY>, github:<owner>:<repo>:<number>.");
  if (attaching && CONNECT && !(await jira.exists(jiraKey))) throw new Refused(`Jira has no ticket ${jiraKey} that desk’s login can read: check the key.`);
  return `jira:${jiraKey}`;
}
