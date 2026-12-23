// /sessions/<id>: a chat with no issue on a page of its own, drawn with the chat's own view, which runs as the user's
// `claude` does (the server's host.ts). /sessions/new starts a new one.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { type LoaderFunctionArgs, replace, useParams } from "react-router";
import { ChatView, makeSession } from "../sessions/Dock";
import { useHarness } from "../sessions/live";
import { sx } from "../ui/sx";

export async function toNewSession({ request }: LoaderFunctionArgs) {
  const id = await makeSession(new URL(request.url).searchParams.get("say") ?? "");
  return replace(id ? `/sessions/${id}` : "/inbox");
}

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
