// /sessions/<id>: a chat with no issue on a page of its own, drawn with the chat's own view, which runs as the user's
// `claude` does (the server's host.ts). /sessions/new starts a new one.
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { Navigate, useParams } from "react-router";
import { ChatView } from "../sessions/Dock";
import { useHarness } from "../sessions/live";

export function NewSession() {
  return <Navigate to={`/sessions/${crypto.randomUUID()}`} replace />;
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
    <div className={`harness${s.meta?.lead ? " teammate" : ""}`}>
      <ChatView s={s} own />
    </div>
  );
});
