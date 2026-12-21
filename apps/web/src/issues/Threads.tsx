import { observer } from "mobx-react-lite";
import { useEffect, useState, type MouseEvent } from "react";
import { usePage } from "../api/page";
import { BELL, BELL_OFF, GLYPH, prGlyph } from "../ui/icons";
import { toggled } from "../ui/menu";
import { toast } from "../ui/toast";
import { IconButton } from "../ui/IconButton";
import { removeLink } from "./actions";
import { addLinkMenu } from "./menus";
import * as stylex from "@stylexjs/stylex";
import { sx } from "../ui/sx";
import { color, radius, space, type } from "../ui/tokens.stylex";

interface FollowedThread {
  id: string;
  chat: string | null;
  source: "jira" | "github" | "web";
  name: string;
  url: string;
  group: "issue" | "pr" | "link";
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
  { key: "link", one: "Web page", many: "Web pages" },
] as const;

const refOf = (name: string) => name.replace(/^.*\//, "").replace("#", " #");

export const Threads = observer(function Threads({ slug }: { slug: string }) {
  const { data, reload } = usePage<{ threads: FollowedThread[] }>(`/api/page/issue-threads?slug=${encodeURIComponent(slug)}`, "", false);
  const [list, setList] = useState<FollowedThread[]>(data?.threads ?? []);
  useEffect(() => { if (data) setList(data.threads); }, [data]);
  const change = async (t: FollowedThread, chat: string, on: boolean) => {
    setList((now) => now.map((x) => (x.id === t.id ? { ...x, on, waiting: on ? 0 : x.waiting } : x)));
    const res = await fetch(`/api/chats/${encodeURIComponent(chat)}/threads/subscribed`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ thread: t.id, on }) });
    if (!res.ok) toast(`Could not ${on ? "subscribe" : "unsubscribe"}: ${((await res.json()) as { detail?: string }).detail ?? res.status}`);
    await reload();
  };
  const groups = GROUPS.map((g) => ({ ...g, rows: list.filter((t) => t.group === g.key) })).filter((g) => g.rows.length);
  const add = (e: MouseEvent<HTMLButtonElement>) => { if (!toggled(e.currentTarget)) addLinkMenu(slug, { anchor: e.currentTarget }); };
  const drop = (t: FollowedThread) => {
    setList((now) => now.filter((x) => x.id !== t.id));
    void removeLink(slug, t.id, t.url);
  };
  return (
    <section {...sx("sec", s.threads)}>
      <div {...stylex.props(s.label)}>Threads<IconButton size="sm" type="button" label="Add thread" title="Add a Jira ticket, pull request or web page" onClick={add} icon={GLYPH.plus} /></div>
      {groups.map((g, n) => (
        <div {...stylex.props(n > 0 && s.groupNext)} key={g.key}>
          <div {...stylex.props(s.groupHead)}><span>{g.rows.length === 1 ? g.one : g.many}</span><span {...stylex.props(s.groupCount)}>{g.rows.length}</span></div>
          {g.rows.map((t) => {
            const lozenge = Boolean(t.source === "jira" && t.status);
            return (
              <div {...stylex.props(s.thread)} key={t.id}>
                <span {...stylex.props(s.glyph)} title={t.source === "jira" ? t.type : t.status}>
                  {t.source === "jira"
                    ? t.typeIcon && <img src={t.typeIcon} width="16" height="16" alt="" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
                    : t.source === "github" ? prGlyph(t.state) : GLYPH.link}
                </span>
                <a {...stylex.props(s.title)} href={t.url} target="_blank" rel="noreferrer">{t.title || t.name}</a>
                {lozenge && <span {...stylex.props(s.lozenge, t.category === "indeterminate" && s.lozengeDoing, t.category === "done" && s.lozengeDone)} data-category={t.category}>{t.status}</span>}
                {t.group !== "link" && <span {...stylex.props(s.ref, lozenge && s.refAfter)}>{refOf(t.name)}</span>}
                {t.chat && <IconButton xstyle={[s.bell, !t.on && s.muted]} type="button" aria-pressed={t.on} label={`Subscribed to ${t.name}`}
                  title={t.on ? "Subscribed: new messages wake this chat. Click to mute." : `Muted${t.waiting ? `: ${t.waiting} waiting` : ""}. Click to subscribe.`}
                  onClick={() => void change(t, t.chat!, !t.on)}
                  icon={<>{t.on ? BELL : BELL_OFF}{!t.on && t.waiting > 0 && <span {...stylex.props(s.count)}>{t.waiting}</span>}</>} />}
                <IconButton xstyle={t.group === "link" && s.end} type="button" label={`Remove ${t.name}`} title="Remove thread" onClick={() => drop(t)} icon={GLYPH.close} />
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
});

const s = stylex.create({
  threads: { maxWidth: 560 },
  label: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    marginTop: 32,
    marginInline: 0,
    marginBottom: space["--space-8"],
    fontSize: type["--font-size-lg"],
    fontWeight: type["--weight-semibold"],
    color: color["--text-1"],
  },
  groupNext: { marginTop: space["--space-12"] },
  groupHead: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    height: 36,
    paddingBlock: 0,
    paddingLeft: space["--space-12"],
    paddingRight: space["--space-8"],
    borderRadius: 7,
    backgroundColor: color["--bg-raised"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-2"],
  },
  groupCount: { fontWeight: type["--weight-regular"], color: color["--text-3"] },
  thread: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    height: 36,
    paddingBlock: 0,
    paddingLeft: space["--space-8"],
    paddingRight: space["--space-4"],
    borderRadius: 7,
    backgroundColor: { default: null, ":hover": color["--bg-hover"] },
  },
  glyph: { flex: "none", display: "grid", placeItems: "center", width: 16, height: 16, color: color["--text-3"] },
  title: {
    flex: "0 1 auto",
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--link"],
    textDecorationLine: { default: "none", ":hover": "underline" },
  },
  lozenge: {
    flex: "none",
    marginLeft: "auto",
    paddingBlock: space["--space-2"],
    paddingInline: space["--space-4"],
    borderRadius: radius["--radius-mark"],
    fontFamily: type["--font"],
    fontSize: 12,
    fontWeight: 400,
    lineHeight: "16px",
    whiteSpace: "nowrap",
    backgroundColor: color["--jira-todo-bg"],
    color: color["--jira-todo-text"],
  },
  lozengeDoing: { backgroundColor: color["--jira-progress-bg"], color: color["--jira-progress-text"] },
  lozengeDone: { backgroundColor: color["--jira-done-bg"], color: color["--jira-done-text"] },
  ref: { flex: "none", marginLeft: "auto", width: 112, fontSize: type["--font-size-xs"], color: color["--text-3"], whiteSpace: "nowrap" },
  refAfter: { marginLeft: 0 },
  end: { marginLeft: "auto" },
  bell: { position: "relative" },
  muted: { color: { default: color["--text-4"], ":hover:not(:disabled)": color["--text-1"] } },
  count: {
    position: "absolute",
    top: 1,
    left: 16,
    minWidth: 14,
    height: 14,
    paddingBlock: 0,
    paddingInline: space["--space-4"],
    borderRadius: 7,
    backgroundColor: color["--accent"],
    fontFamily: type["--font"],
    fontSize: 10,
    fontWeight: type["--weight-semibold"],
    lineHeight: "14px",
    color: color["--on-accent"],
  },
});
