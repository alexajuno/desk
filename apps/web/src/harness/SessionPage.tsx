// /sessions/<id>: a chat with no issue on a page of its own, drawn with the chat's own view, which runs as the user's
// `claude` does (the server's host.ts). /sessions/new starts a new one.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { type LoaderFunctionArgs, replace, useParams } from "react-router";
import { prime } from "../api/page";
import { rowsIn, splashUp } from "../app/splash";
import { ID } from "../lib/desk";
import { phone } from "../lib/phone";
import { ChatView, makeSession } from "../sessions/Dock";
import { useHarness } from "../sessions/live";
import { issues } from "../store/issues";
import { BarApps } from "../frame/Apps";
import { Bar } from "../ui/Page";
import { sx } from "../ui/sx";

export async function toNewSession({ request }: LoaderFunctionArgs) {
  const id = await makeSession(new URL(request.url).searchParams.get("say") ?? "");
  return id ? replace(`/sessions/${id}`) : null;
}

export async function toIssue({ params }: LoaderFunctionArgs) {
  await rowsIn();
  const { slug: asked = "" } = params, slug = (ID.test(asked) && issues.slugOfId(asked)) || asked;
  if (issues.bySlug.has(slug) && !issues.sessionOf(slug)) {
    const id = await makeSession("", slug);
    if (id) return replace(`/sessions/${id}`);
  }
  return slug === asked ? prime(`/api/page/issue/${slug}`) : replace(`/issue/${slug}`);
}

async function latestChat(): Promise<string | null> {
  try {
    const res = await fetch("/api/page/latest", { cache: "no-store" });
    return res.ok ? ((await res.json()) as { path: string | null }).path : null;
  } catch {
    return null;
  }
}

export async function toLatest(args: LoaderFunctionArgs) {
  const path = phone.matches && !new URL(args.request.url).searchParams.has("say") ? await latestChat() : null;
  return path ? replace(path) : toNewSession(args);
}

export const toFirst = (args: LoaderFunctionArgs) => (splashUp() ? toLatest(args) : toNewSession(args));

export const NoSession = () => <Bar crumb={<BarApps />} />;

export function SessionPage() {
  const { id = "" } = useParams();
  return <Session key={id} id={id} />;
}

const Session = observer(function Session({ id }: { id: string }) {
  const s = useHarness(id);
  const title = s.meta?.title ?? "Session";
  useEffect(() => { document.title = `${title} · desk`; }, [title]);
  return (
    <div {...sx(s.meta?.lead ? "harness teammate" : "harness", h.harness)}>
      <ChatView s={s} own />
    </div>
  );
});

const h = stylex.create({
  harness: { flex: 1, minHeight: 0 },
});
