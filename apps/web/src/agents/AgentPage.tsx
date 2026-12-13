// An agent's page (/agent/<name>), which its row under the sidebar's Agents opens: its chats, the one at work first, then
// the one that moved last, each opening its chat. "i also need to be able to jump to any session/agent chat
// to check and learn how is it doing" (the user, 12 Nov).
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { cloneElement, useEffect } from "react";
import { useParams } from "react-router";
import { usePage } from "../api/page";
import { Go } from "../app/nav";
import { Pill } from "../ui/Chip";
import { GLYPH, Ring } from "../ui/icons";
import { Bar, BarTitle, Page, Scroll } from "../ui/Page";
import { sx } from "../ui/sx";
import { color, space, type } from "../ui/tokens.stylex";

interface AgentData {
  name: string;
  description: string;
  inbox: "all" | "none" | "needs";
  chats: { session: string; title: string; working: boolean; unread: boolean; moved_short: string }[];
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
      <Bar crumb={<BarTitle xstyle={s.crumb}>{cloneElement(GLYPH.chat, sx("glyph", s.glyph))}{name}</BarTitle>} />
      <Scroll>
        {data && (
          <Page>
            <p {...stylex.props(s.about)}>{data.description} {INBOX[data.inbox]}</p>
            <h2 {...stylex.props(s.head)}>Chats</h2>
            {data.chats.map((c) => (
              <Go key={c.session} className="item project-row" to={`/sessions/${c.session}`}>
                <Ring />
                <span className="title">{c.title}</span>
                {c.working && <Pill>Working</Pill>}
                {c.unread && <span className="unread" aria-label="Unread" />}
                <span className="spacer" />
                <span className="date">{c.moved_short}</span>
              </Go>
            ))}
            {!data.chats.length && <p {...stylex.props(s.empty)}>No chats yet.</p>}
          </Page>
        )}
      </Scroll>
    </>
  );
});

const s = stylex.create({
  crumb: { display: "flex", alignItems: "center", gap: space["--space-8"] },
  glyph: { color: color["--text-2"] },
  about: { margin: 0, paddingTop: space["--space-12"], paddingInline: space["--space-16"], paddingBottom: space["--space-4"], color: color["--text-3"] },
  head: {
    margin: 0, paddingTop: 18, paddingInline: space["--space-16"], paddingBottom: space["--space-6"],
    fontSize: type["--font-size-xs"], fontWeight: type["--weight-medium"], color: color["--text-3"],
  },
  empty: { paddingBlock: space["--space-4"], paddingInline: space["--space-16"], color: color["--text-3"] },
});
