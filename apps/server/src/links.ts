import * as github from "./github.ts";
import * as jira from "./jira.ts";

export const isThread = (link: string) => !/^https?:/i.test(link);

export const urlOf = (link: string) => (!isThread(link) ? link : link.startsWith("jira:") ? jira.linkOf(link.slice("jira:".length)) : github.linkOf(link));
