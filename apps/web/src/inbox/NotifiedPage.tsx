import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { Navigate, useSearchParams } from "react-router";
import { postJson } from "../api/http";
import { openSearch } from "../search/SearchBox";
import { issues } from "../store/issues";
import { Bar, BarTitle } from "../ui/Page";

export const unreadOf = (slug: string) => [...issues.inbox.values()].filter((r) => r.slug === slug && r.read === null && !r.session).map((r) => r.id).join(" ");

export function useRead(slug: string) {
  const unread = slug ? unreadOf(slug) : "";
  useEffect(() => { if (unread) void postJson("/api/inbox/read", { keys: unread.split(" ") }); }, [unread]);
}

export const NotifiedPage = observer(function NotifiedPage() {
  const slug = useSearchParams()[0].get("i") ?? "", row = [...issues.inbox.values()].find((r) => r.slug === slug);
  const session = row?.session ?? issues.chats.get(slug)?.session;
  useRead(slug);
  useEffect(() => { if (!slug) openSearch(); }, [slug]);
  useEffect(() => { document.title = "Agents · rein"; }, []);
  if (issues.bySlug.has(slug)) return <Navigate to={`/issue/${slug}`} replace />;
  if (session) return <Navigate to={`/sessions/${session}`} replace />;
  if (!slug) return <Navigate to="/" replace />;
  return (
    <Bar crumb={<BarTitle>Nothing here</BarTitle>} />
  );
});
