export interface Entry { by: "you" | "claude"; body: string; at: number; fresh?: true }

export type Item =
  | { kind: "event"; id: string; at: number; what: "created" | "file"; name?: string }
  | { kind: "thread"; id: string; at: number; comments: Entry[]; resolved: boolean };

const at = (clock: string) => Date.parse(`2026-12-17T${clock}:00+07:00`);

const made = (created: string): Item => ({ kind: "event", id: "created", at: Date.parse(created) || 0, what: "created" });

const MADE_UP: Record<string, Item[]> = {
  "igh-code-comes-faster-than-qa-can-test-so-tickets": [
    { kind: "event", id: "file", at: at("12:26") + 30000, what: "file", name: "igh-qa-flow-board.drawio.svg" },
    {
      kind: "thread", id: "a", at: at("12:31"), resolved: false,
      comments: [{ by: "you", at: at("12:31"), body: "feel like everything's there... and the diagram has become so huge" }],
    },
    {
      kind: "thread", id: "b", at: at("12:34"), resolved: false,
      comments: [
        { by: "you", at: at("12:34"), body: "@claude feel like don't rename the \"qa review\" to \"on staging\", just tag qa review (on staging) is better" },
        { by: "claude", at: at("12:35"), body: "The board now says QA Review (on staging), and the status keeps its name in Jira, so nobody has to learn a new one." },
      ],
    },
    {
      kind: "thread", id: "c", at: at("12:41"), resolved: true,
      comments: [
        { by: "you", at: at("12:41"), body: "hum, maybe there is a github rule on genai-api that it always requires my approval to merge a pr?" },
        { by: "claude", at: at("12:42"), body: "You half remembered it. On genai-api anyone's approval counts, not only yours." },
      ],
    },
  ],
};

export const activityFor = (slug: string, created: string): Item[] => [made(created), ...(MADE_UP[slug] ?? [])];
