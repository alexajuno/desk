import * as github from "./github.ts";
import * as jira from "./jira.ts";

export const urlOf = (link: string) => (link.startsWith("jira:") ? jira.linkOf(link.slice("jira:".length)) : github.linkOf(link));
