// A Slack or mail thread's messages as its pane reads them (the server's threads.ts, pane, through /api/page/thread),
// and where your reply to it goes, which your box says: the Inbox's pane under the thread (Thread.tsx), and the box
// above the composer of the chat that follows it (sessions/YourReply.tsx).

export interface Message {
  id: string;
  source: "slack" | "mail";
  place: string;
  who: string;
  text: string;
  link: string;
  at: number;
  verdict: "now" | "later" | null;
  why: string;
  mine: boolean; // yours
  desk: boolean; // sent from desk
  reactions: Reaction[];
  files: { name: string; kind: string; size: number | null; link: string }[];
}

export interface Reaction {
  name: string; // Slack's, such as +1 or eyes, ::skin-tone-2 after it for a tone
  count: number;
  mine: boolean;
  image?: string; // the workspace's own emoji, its picture's address
}

// The thread a Slack message is a reply in, by its thread's ts, read from its link (the server's slack.ts, linkOf); none
// for a message straight in its channel or DM, a thread's first message included.
export const threadOf = (m: Message) => m.link.match(/[?&]thread_ts=(\d+\.\d+)/)?.[1] ?? null;

export interface Where {
  source: "slack" | "mail";
  whom: string; // after "Reply as you" and "You replied": "in #imagenhub, in minhnt’s thread", "to chinhdt"
  placeholder: string;
  in?: string; // the thread of a DM's or group DM's the reply goes into, by its ts (the server's replies.ts, yours)
}

// Where your reply goes: in whose thread in which channel, to whom in a DM or by mail. A mail goes to the thread's last
// sender who is not you, as Gmail's Reply. In a DM or a group DM it goes where the talk is: into the thread its newest
// message is a reply in, else straight in it ("currently reply to a in-thread msg isn't sent in the same thread", the
// user, 16 Nov).
export function whereTo(thread: string, all: Message[]): Where {
  const last = all[all.length - 1], root = all[0], source = last.source;
  const them = [...all].reverse().find((n) => !n.mine)?.who ?? last.who;
  if (source === "mail") return { source, whom: `to ${them}`, placeholder: `Reply to ${them}, as you` };
  const hangs = thread.split(":").length === 2 ? threadOf(last) : null;
  if (hangs) {
    const started = all.find((n) => n.id.endsWith(`:${hangs}`)), whose = started ? (started.mine ? "your" : `${started.who}’s`) : "the";
    const to = last.place === "DM" ? `to ${them}` : `in the ${last.place}`;
    return { source, whom: `${to}, in ${whose} thread`, placeholder: `Reply in ${whose} thread, as you`, in: hangs };
  }
  if (last.place === "DM") return { source, whom: `to ${them}`, placeholder: `Reply to ${them}, as you` };
  if (last.place.startsWith("group DM")) return { source, whom: `in the ${last.place}`, placeholder: "Reply in the group DM, as you" };
  if (thread.split(":").length !== 3) return { source, whom: `in ${last.place}`, placeholder: `Reply in ${last.place}, as you` };
  const whose = root.mine ? "your" : `${root.who}’s`;
  return { source, whom: `in ${last.place}, in ${whose} thread`, placeholder: `Reply in ${whose} thread, as you` };
}
