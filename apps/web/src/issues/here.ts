import { deskPath } from "../app/nav";
import { issues } from "../store/issues";

export function slugHere(): string | null {
  const [, page, at = ""] = /^\/(issue|sessions)\/([^/]+)$/.exec(deskPath()) ?? [], name = decodeURIComponent(at);
  return page === "issue" ? name : page ? issues.issueOf(name) : null;
}
