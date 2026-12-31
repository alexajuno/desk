// desk's vocabulary: a chat's statuses, as the server's chats.ts holds them.
export type Status = State | "review";
export type State = "backlog" | "running" | "waiting" | "done" | "dropped";

export const STATES: State[] = ["backlog", "running", "waiting", "done", "dropped"];

const STATE_NAMES: Record<State, string> = {
  backlog: "Backlog", running: "In progress", waiting: "Waiting", done: "Done", dropped: "Dropped",
};
export const STATUS_NAMES: Record<Status, string> = { ...STATE_NAMES, review: "In review" };

// Vietnamese titles match without their marks: "viec" finds "việc".
export const KEY = "DESK";

export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").toLowerCase();
