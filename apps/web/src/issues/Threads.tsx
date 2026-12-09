import { useCallback, useEffect, useState } from "react";
import { BELL, BELL_OFF, prGlyph } from "../ui/icons";
import { toast } from "../ui/toast";

interface FollowedThread {
  id: string;
  chat: string;
  source: "jira" | "github";
  name: string;
  url: string;
  group: "issue" | "pr";
  title?: string;
  state?: string;
  status?: string;
  category?: string;
  type?: string;
  typeIcon?: string;
  on: boolean;
  waiting: number;
}

const GROUPS = [
  { key: "issue", one: "Issue", many: "Issues" },
  { key: "pr", one: "Pull request", many: "Pull requests" },
] as const;

const refOf = (name: string) => name.replace(/^.*\//, "").replace("#", " #");

export function Threads({ slug }: { slug: string }) {
  const [list, setList] = useState<FollowedThread[]>([]);
  const read = useCallback(async () => {
    const res = await fetch(`/api/page/issue-threads?slug=${encodeURIComponent(slug)}`, { cache: "no-store" });
    if (res.ok) setList(((await res.json()) as { threads: FollowedThread[] }).threads);
  }, [slug]);
  useEffect(() => { void read(); }, [read]);
  const change = async (t: FollowedThread, on: boolean) => {
    setList((now) => now.map((x) => (x.id === t.id ? { ...x, on, waiting: on ? 0 : x.waiting } : x)));
    const res = await fetch(`/api/chats/${encodeURIComponent(t.chat)}/threads/subscribed`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ thread: t.id, on }) });
    if (!res.ok) toast(`Could not ${on ? "subscribe" : "unsubscribe"}: ${((await res.json()) as { detail?: string }).detail ?? res.status}`);
    await read();
  };
  const groups = GROUPS.map((g) => ({ ...g, rows: list.filter((t) => t.group === g.key) })).filter((g) => g.rows.length);
  if (!groups.length) return null;
  return (
    <section className="sec details-threads">
      <div className="section-label">Threads</div>
      {groups.map((g) => (
        <div className="thread-group" key={g.key}>
          <div className="thread-group-head"><span>{g.rows.length === 1 ? g.one : g.many}</span><span className="thread-group-count">{g.rows.length}</span></div>
          {g.rows.map((t) => (
            <div className="thread" key={t.id}>
              <span className="thread-glyph" title={t.source === "jira" ? t.type : t.status}>
                {t.source === "jira"
                  ? t.typeIcon && <img src={t.typeIcon} width="16" height="16" alt="" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
                  : prGlyph(t.state)}
              </span>
              <a className="thread-title" href={t.url} target="_blank" rel="noreferrer">{t.title || t.name}</a>
              {t.source === "jira" && t.status && <span className="lozenge" data-category={t.category}>{t.status}</span>}
              <span className="thread-ref">{refOf(t.name)}</span>
              <button className="thread-bell" type="button" aria-pressed={t.on} aria-label={`Subscribed to ${t.name}`}
                title={t.on ? "Subscribed: new messages wake this chat. Click to mute." : `Muted${t.waiting ? `: ${t.waiting} waiting` : ""}. Click to subscribe.`}
                onClick={() => void change(t, !t.on)}>
                {t.on ? BELL : BELL_OFF}{!t.on && t.waiting > 0 && <span className="thread-count">{t.waiting}</span>}
              </button>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}
