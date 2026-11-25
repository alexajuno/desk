// /sessions/<id>: one session of desk's harness (the server's harness/), which runs a bare Claude Code, drawn with the
// chat's own view. /sessions/new starts a new one.
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { Navigate, useParams } from "react-router";
import { ChatView } from "../sessions/Dock";
import { useHarness } from "../sessions/live";
import { ModelPicker } from "./ModelPicker";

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
    <div className="harness">
      <ChatView s={s} runs={runs && <ModelPicker runs={runs} onPick={(set, shown) => void s.pick(set, shown)} />} />
    </div>
  );
});
