import { useEffect } from "react";
import { createBrowserRouter, type LoaderFunctionArgs, Navigate, useLocation, useParams } from "react-router";
import { prime } from "../api/page";
import { AgentPage } from "../agents/AgentPage";
import { Frame } from "../frame/Frame";
import { IssuePage } from "../issues/IssuePage";
import { FilePage } from "../files/FilePage";
import { NotifiedPage } from "../inbox/NotifiedPage";
import { ExtensionsPage } from "../extensions/ExtensionsPage";
import { DesignPage } from "../design/DesignPage";
import { phone } from "../lib/phone";
import { openSearch } from "../search/SearchBox";
import { SettingsPage } from "../settings/SettingsPage";
import { NoSession, SessionPage, toFirst, toLatest, toNewSession } from "../harness/SessionPage";
import { AppPage, moduleIn } from "./AppPage";
import { Crashed } from "./Crashed";
import { rowsIn } from "./splash";

// Each page's loader fetches its JSON before the router moves to it, so the page on screen stays until the next one can
// draw whole (api/page.ts, prime). The first page desk opens on waits the same way, under the splash (app/splash.ts).
const at = (url: (args: LoaderFunctionArgs) => string) => (args: LoaderFunctionArgs) => prime(url(args));
// Under the splash nothing draws until the first page can (react-router's own fallback warns when a route has none).
const Booting = () => null;

const unlessAsked = (...names: string[]) => (args: LoaderFunctionArgs) =>
  !phone.matches || names.some((name) => args.params[name] ?? new URL(args.request.url).searchParams.get(name)) ? null : toLatest(args);

function Listed({ words = "" }: { words?: string }) {
  const { slug = "" } = useParams(), typed = new URLSearchParams(useLocation().search).get("q") ?? (slug || words);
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
    { path: "/todos", element: <Listed words="todo" /> },
    { path: "/agent/:name", element: <AgentPage />, loader: at(({ params }) => `/api/page/agent/${params.name}`) },
    { path: "/issue/:slug", element: <IssuePage />, loader: at(({ params }) => `/api/page/issue/${params.slug}`) },
    { path: "/issue/:slug/f/:name", element: <FilePage />,
      loader: at(({ params }) => `/api/page/file/${params.slug}/${encodeURIComponent(params.name ?? "")}`) },
    { path: "/inbox", element: <NotifiedPage />, loader: unlessAsked("i") },
    { path: "/sessions/new", element: <NoSession />, loader: toNewSession },
    { path: "/sessions/:id", element: <SessionPage /> },
    { path: "/extensions", element: <ExtensionsPage /> },
    { path: "/extensions/:id", element: <ExtensionsPage /> },
    { path: "/design", element: <DesignPage /> },
    { path: "/settings", element: <Navigate to="/settings/preferences" replace /> },
    { path: "/settings/:section", element: <SettingsPage />, loader: at(() => "/api/settings") },
    { path: "/:app/*", element: <AppPage />, loader: moduleIn, shouldRevalidate: () => false },
  ] }],
);
