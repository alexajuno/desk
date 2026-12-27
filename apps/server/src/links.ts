import * as github from "./github.ts";
import * as jira from "./jira.ts";

export function urlOf(link: string): string {
  if (link.startsWith("jira:")) return jira.linkOf(link.slice("jira:".length));
  if (link.startsWith("github:")) return github.linkOf(link);
  return "";
}
