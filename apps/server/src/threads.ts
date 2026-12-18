// The threads a chat follows, Jira tickets and GitHub pull requests: what each is for Claude, how it is read whole, and how
// the id desk gives it is made from a link (idOf). A chat follows a thread with no end, and its news goes on the chat's
// row (pages.ts, withNews). A desk that connects to nothing, a test desk, reads the notices.
import * as chats from "./chats.ts";
import * as github from "./github.ts";
import * as jira from "./jira.ts";
import { CONNECT } from "./config.ts";
import * as notices from "./notices.ts";

// A thread's message as a chat reads it.
export interface Said {
  who: string;
  at: number; // seconds
  text: string;
}

export const IS = /^(jira|github):[\w.:-]+$/;

// Where each kind of thread lives, as the chat's messages name it.
export const WHERE: Record<notices.Notice["source"], string> = { jira: "Jira", github: "GitHub" };

// What the thread is, for Claude: "the Jira ticket IGH-333", "the pull request qikify/genai-api#1".
export const kindOf = (n: notices.Notice) => (n.source === "jira" ? `the Jira ticket ${n.place}` : `the pull request ${n.place}`);

// The thread as it stands, oldest first: from where it lives, else from desk's notices.
export async function whole(thread: string): Promise<Said[]> {
  if (CONNECT) {
    try {
      if (thread.startsWith("github:")) return await github.thread(thread);
      if (thread.startsWith("jira:")) return await jira.thread(thread);
    } catch (e) {
      console.error(`threads: reading a ${thread.split(":")[0]} thread, ${(e as Error).message}`); // its name and text stay out of the log
    }
  }
  return (await notices.ofThread(thread)).map(({ who, at, text }) => ({ who, at, text }));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");
const when = (at: number) => {
  const d = new Date(at * 1000);
  return `${MONTHS[d.getMonth()]} ${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

// The thread as Claude reads it: each message under who wrote it and when.
export const asText = (said: Said[]) => said.map((s) => `${s.who}, ${when(s.at)}:\n${s.text.trim()}`).join("\n\n");

// ---- A thread a chat attaches or lets go of (chats.ts, follow), by the chat's own call to desk's API on the user's
// word, such as "minhnt opened another ticket about it, follow that too": one way, with no button ("maybe just need a
// single way through the chat is enough. the model will handle call to api endpoint", the user, 3 Nov).

const JIRA_LINK = /^https:\/\/[\w-]+\.atlassian\.net\/(?:jira\/)?browse\/([A-Za-z][A-Za-z0-9]+-\d+)(?:[?#]\S*)?$/; // a ticket's page

export class Refused extends Error {}

// desk's id for the thread given: its id as given, or read from its link: jira:<KEY> for a ticket, and
// github:<owner>:<repo>:<number> for a pull request.
export async function idOf(given: string, attaching: boolean): Promise<string> {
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
