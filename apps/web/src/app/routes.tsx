import { useEffect } from "react";
import { createBrowserRouter, type LoaderFunctionArgs, Navigate, redirect, replace, useLocation, useParams } from "react-router";
import { prime } from "../api/page";
import { AgentPage } from "../agents/AgentPage";
import { Frame } from "../frame/Frame";
import { NotifiedPage } from "../inbox/NotifiedPage";
import { DesignPage } from "../design/DesignPage";
import { phone } from "../lib/phone";
import { openSearch } from "../search/SearchBox";
import { NoSession, SessionPage, toFirst, toLatest, toNewSession } from "../harness/SessionPage";
import { Crashed } from "./Crashed";
import { rowsIn } from "./splash";

// Each page's loader fetches its JSON before the router moves to it, so the page on screen stays until the next one can
// draw whole (api/page.ts, prime). The first page desk opens on waits the same way, under the splash (app/splash.ts).
const at = (url: (args: LoaderFunctionArgs) => string) => (args: LoaderFunctionArgs) => prime(url(args));
// Under the splash nothing draws until the first page can (react-router's own fallback warns when a route has none).
const Booting = () => null;

const unlessAsked = (...names: string[]) => (args: LoaderFunctionArgs) =>
  !phone.matches || names.some((name) => args.params[name] ?? new URL(args.request.url).searchParams.get(name)) ? null : toLatest(args);

// An issue's old address, /issue/<slug> or /issue/DESK-<n>, opens the chat it went into, and with none, the list.
async function toWent({ params, request }: LoaderFunctionArgs) {
  const res = await fetch(`/api/went/${encodeURIComponent(params.id ?? "")}`, { cache: "no-store" }).catch(() => null);
  const session = res?.ok ? ((await res.json()) as { session: string | null }).session : null;
  if (!session) return null;
  // Until a link's page has loaded, the address bar holds the page being left, which Back has to find.
  return location.pathname === new URL(request.url).pathname ? replace(`/sessions/${session}`) : redirect(`/sessions/${session}`);
}

function Listed() {
  const { slug = "" } = useParams(), typed = new URLSearchParams(useLocation().search).get("q") ?? slug;
  useEffect(() => openSearch(typed || undefined), [typed]);
  return <Navigate to="/" replace />;
}

// desk's pages, at the addresses they always had. The frame waits for desk's rows once, as desk opens; after that it
// has them, kept current over the sync socket.
export const router = createBrowserRouter(
  [{ element: <Frame />, errorElement: <Crashed />, HydrateFallback: Booting, loader: rowsIn, shouldRevalidate: () => false, children: [
    { path: "/", element: <NoSession />, loader: toFirst },
    ...["/issues", "/backlog", "/issues/active", "/issues/backlog", "/projects", "/project/:slug", "/project/:slug/*", "/teams", "/team/:slug", "/team/:slug/*", "/chats", "/search", "/sessions"]
      .map((path) => ({ path, element: <Listed />, loader: unlessAsked("q", "slug") })),
    { path: "/agent/:name", element: <AgentPage />, loader: at(({ params }) => `/api/page/agent/${params.name}`) },
    { path: "/issue/:id", element: <Listed />, loader: toWent },
    { path: "/inbox", element: <NotifiedPage />, loader: unlessAsked("i") },
    { path: "/sessions/new", element: <NoSession />, loader: toNewSession },
    { path: "/sessions/:id", element: <SessionPage /> },
    { path: "/design", element: <DesignPage /> },
  ] }],
);
