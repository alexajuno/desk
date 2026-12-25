import { prGlyph, slackMark } from "../ui/icons";

export interface FollowedThread {
  id: string;
  chat: string | null;
  source: "jira" | "github" | "slack";
  name: string;
  url: string;
  group: "issue" | "pr" | "slack";
  title?: string;
  state?: string;
  status?: string;
  category?: string;
  type?: string;
  typeIcon?: string;
  on: boolean;
  waiting: number;
}

export const threadsUrl = (slug: string) => `/api/page/issue-threads?slug=${encodeURIComponent(slug)}`;

export const refOf = (t: FollowedThread) => (t.source === "github" ? t.name.replace(/^.*\//, "").replace("#", " #") : t.name);

export const threadIcon = (t: FollowedThread) =>
  t.source === "jira"
    ? t.typeIcon && <img src={t.typeIcon} width="16" height="16" alt="" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
    : t.source === "slack" ? slackMark(16) : prGlyph(t.state);
