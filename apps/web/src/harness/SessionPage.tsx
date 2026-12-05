// /sessions/<id>: a chat with no issue on a page of its own, drawn with the chat's own view, which runs as the user's
// `claude` does (the server's host.ts). /sessions/new starts a new one.
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { Navigate, useParams } from "react-router";
import { ChatView } from "../sessions/Dock";
import { useHarness } from "../sessions/live";
import { effortName } from "../sessions/models";

export function NewSession() {
  return <Navigate to={`/sessions/${crypto.randomUUID()}`} replace />;
}

export function SessionPage() {
  const { id = "" } = useParams();
  return <Session key={id} id={id} />;
}

const Session = observer(function Session({ id }: { id: string }) {
  const s = useHarness(id);
  const title = s.meta?.title ?? "Session", runs = s.meta?.runs;
  useEffect(() => { document.title = `${title} · desk`; }, [title]);
  return (
    <div className={`harness${s.meta?.lead ? " teammate" : ""}`}>
      {/* Shown only: /model and /effort go to Claude Code as typed, which changes them (Dock.tsx, send). */}
      <ChatView s={s} own runs={runs && <span className="runs" title="Model and effort">{runs.name}{runs.effort && <span className="effort">{effortName(runs.effort)}</span>}</span>} />
    </div>
  );
});
