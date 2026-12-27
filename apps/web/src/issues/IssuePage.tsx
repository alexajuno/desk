// /issue/<slug>: the chat that works it, which the Dock draws over this page (harness/SessionPage.tsx, toIssue).
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { useParams } from "react-router";
import { BarApps } from "../frame/Apps";
import { useRead } from "../inbox/NotifiedPage";
import { issues } from "../store/issues";
import { Bar, BarTitle } from "../ui/Page";

export const IssuePage = observer(function IssuePage() {
  const { slug = "" } = useParams(), title = issues.bySlug.get(slug)?.title;
  useEffect(() => { document.title = `${title ?? "Nothing here"} · desk`; }, [title]);
  useRead(slug);
  return <Bar crumb={<><BarApps /><BarTitle>{title ?? "Nothing here"}</BarTitle></>} />;
});
