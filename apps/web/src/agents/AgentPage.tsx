// An agent's page (/agent/<name>), which its row under the sidebar's Agents opens: its chats, the one at work first, then
// the one that moved last, each opening its chat; and for a role of the company, the events it owns and what the gate
// last said on each of its subjects (the server's events.ts). "i also need to be able to jump to any session/agent chat
// to check and learn how is it doing" (the user, 12 Nov).
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { useParams } from "react-router";
import { usePage } from "../api/page";
import { Go } from "../app/nav";
import { Bar } from "../frame/Bar";
import { GLYPH, Ring } from "../ui/icons";

interface AgentData {
  name: string;
  description: string;
  inbox: "all" | "none" | "needs";
  chats: { session: string; title: string; subject: string | null; working: boolean; unread: boolean; moved_short: string }[];
  events: { id: number; at_short: string; subject: string; kind: string; line: string }[];
  gates: { topic: string; subject: string; at: string | null; gate: string | null }[];
}

const INBOX: Record<AgentData["inbox"], string> = {
  all: "Every turn it takes reaches your Inbox.",
  none: "Its turns stay here: what needs you goes up its chain.",
  needs: "A turn reaches your Inbox only when it says it needs you.",
};

export function AgentPage() {
  const { name = "" } = useParams();
  return <Agent key={name} name={name} />;
}

const Agent = observer(function Agent({ name }: { name: string }) {
  const { data } = usePage<AgentData>(`/api/page/agent/${name}`);
  useEffect(() => { document.title = `${name} · desk`; }, [name]);
  return (
    <>
      <Bar crumb={<span className="bar-title project-crumb">{GLYPH.chat}{name}</span>} />
      <div className="scroll">
        {data && (
          <div className="page agent-page">
            <p className="muted agent-about">{data.description} {INBOX[data.inbox]}</p>
            <h2 className="agent-head">Chats</h2>
            {data.chats.map((c) => (
              <Go key={c.session} className="item project-row" to={`/sessions/${c.session}`}>
                <Ring />
                <span className="title">{c.title}</span>
                {c.working && <span className="pill">Working</span>}
                {c.unread && <span className="unread" aria-label="Unread" />}
                <span className="spacer" />
                <span className="date">{c.moved_short}</span>
              </Go>
            ))}
            {!data.chats.length && <p className="muted agent-empty">No chats yet.</p>}
            {data.gates.length > 0 && (
              <>
                <h2 className="agent-head">Its subjects</h2>
                {data.gates.map((g) => (
                  <div key={g.topic} className="item project-row agent-gate" title={g.gate ?? ""}>
                    <span className="title">{g.subject}</span>
                    <span className="muted agent-line">{g.gate}</span>
                  </div>
                ))}
              </>
            )}
            {data.events.length > 0 && (
              <>
                <h2 className="agent-head">Events</h2>
                {data.events.map((e) => (
                  <div key={e.id} className="item project-row agent-event" title={e.line}>
                    <span className="pill">{e.subject}</span>
                    <span className="agent-line">{e.line}</span>
                    <span className="spacer" />
                    <span className="date">{e.at_short}</span>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
});
