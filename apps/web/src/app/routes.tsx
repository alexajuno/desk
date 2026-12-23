import { useEffect } from "react";
import { createBrowserRouter, type LoaderFunctionArgs, Navigate, useLocation, useParams } from "react-router";
import { prime } from "../api/page";
import { AgentPage } from "../agents/AgentPage";
import { Frame } from "../frame/Frame";
import { IssuePage } from "../issues/IssuePage";
import { FilePage } from "../files/FilePage";
import { InboxPage } from "../inbox/InboxPage";
import { keeperAt, keeperPath } from "../keeper/address";
import { ChatsPage } from "../lists/ChatsPage";
import { ExtensionsPage } from "../extensions/ExtensionsPage";
import { DesignPage } from "../design/DesignPage";
import { IssuesPage } from "../lists/IssuesPage";
import { listUrl } from "../lists/useList";
import { openSearch } from "../search/SearchBox";
import { SettingsPage } from "../settings/SettingsPage";
import { NewSession, SessionPage } from "../harness/SessionPage";
import { Crashed } from "./Crashed";
import { rowsIn } from "./splash";

// Each page's loader fetches its JSON before the router moves to it, so the page on screen stays until the next one can
// draw whole (api/page.ts, prime). The first page desk opens on waits the same way, under the splash (app/splash.ts).
const search = (request: Request) => new URL(request.url).search;
const at = (url: (args: LoaderFunctionArgs) => string) => (args: LoaderFunctionArgs) => prime(url(args));
// Under the splash nothing draws until the first page can (react-router's own fallback warns when a route has none).
const Booting = () => null;

// The search page left on 31 Oct for the box over the page (step 1.7): its old address, from history or a bookmark, opens
// the box over the Inbox with its words typed.
function OldSearch() {
  const q = new URLSearchParams(useLocation().search).get("q") ?? "";
  useEffect(() => openSearch(q), [q]);
  return <Navigate to="/inbox" replace />;
}

// The Backlog listed every open issue, and became All issues on 17 Oct; a link to it, in an issue's text, keeps its view.
function ToIssues() {
  return <Navigate to={`/issues${useLocation().search}`} replace />;
}


// Teams and projects left desk for labels on 17 Nov (the server's labels.ts): a link to a team's pages, or a project's, in
// an issue's text, lists the issues its label holds, project:<team> or epic:<project>.
function ToLabelled({ label }: { label: string }) {
  const { slug = "" } = useParams();
  return <Navigate to={slug ? `/issues?label.${label}=${encodeURIComponent(slug)}` : "/issues"} replace />;
}

function toKeeper({ request }: LoaderFunctionArgs) {
  location.replace(keeperAt(keeperPath(new URL(request.url).pathname)));
  return new Promise<never>(() => {});
}

// desk's pages, at the addresses they always had. The frame waits for desk's rows once, as desk opens; after that it
// has them, kept current over the sync socket.
export const router = createBrowserRouter(
  [{ element: <Frame />, errorElement: <Crashed />, HydrateFallback: Booting, loader: rowsIn, shouldRevalidate: () => false, children: [
    // desk opens on the Inbox; All issues is a click away, on E.
    { path: "/", element: <Navigate to="/inbox" replace /> },
    { path: "/issues", element: <IssuesPage />, loader: at(({ request }) => listUrl("/issues", "/api/page/issues", search(request))) },
    // The Issues tabs Active and Backlog left on 17 Nov for the one list.
    ...["/backlog", "/issues/active", "/issues/backlog"].map((path) => ({ path, element: <ToIssues /> })),
    ...["/projects", "/project/:slug", "/project/:slug/*"].map((path) => ({ path, element: <ToLabelled label="epic" /> })),
    { path: "/agent/:name", element: <AgentPage />, loader: at(({ params }) => `/api/page/agent/${params.name}`) },
    ...["/teams", "/team/:slug", "/team/:slug/*"].map((path) => ({ path, element: <ToLabelled label="project" /> })),
    { path: "/issue/:slug", element: <IssuePage />, loader: at(({ params }) => `/api/page/issue/${params.slug}`) },
    { path: "/issue/:slug/f/:name", element: <FilePage />,
      loader: at(({ params }) => `/api/page/file/${params.slug}/${encodeURIComponent(params.name ?? "")}`) },
    // The Inbox fetches nothing: its rows and its open issue come over the sync socket.
    { path: "/inbox", element: <InboxPage /> },
    { path: "/todos", element: <Navigate to="/issues?label.kind=todo" replace /> },
    { path: "/chats", element: <ChatsPage /> },
    { path: "/search", element: <OldSearch /> },
    // Sessions left the sidebar on 17 Oct: it lists what runs, and the search finds the rest.
    { path: "/sessions", element: <Navigate to="/inbox" replace /> },
    { path: "/sessions/new", element: <NewSession /> },
    { path: "/sessions/:id", element: <SessionPage /> },
    { path: "/extensions", element: <ExtensionsPage /> },
    { path: "/extensions/:id", element: <ExtensionsPage /> },
    { path: "/design", element: <DesignPage /> },
    { path: "/settings", element: <Navigate to="/settings/preferences" replace /> },
    { path: "/settings/:section", element: <SettingsPage />, loader: at(() => "/api/settings") },
  ] },
  ...["/keeper/*", "/life/*"].map((path) => ({ path, HydrateFallback: Booting, loader: toKeeper }))],
);
