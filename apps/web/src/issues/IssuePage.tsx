// An issue's page (templates/issue.html), for one with no chat: any other opens its chat. The top bar's crumb and its … button, then the issue (IssueView).
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { Fragment, useEffect, useRef } from "react";
import { Navigate, useParams } from "react-router";
import { usePage } from "../api/page";
import { useRead } from "../inbox/NotifiedPage";
import { Bar, BarCrumb, BarLink, BarMore, BarSep, Scroll } from "../ui/Page";
import { ID } from "../lib/rein";
import { issues } from "../store/issues";
import { toggled } from "../ui/menu";
import { MORE_ICON } from "../ui/icons";
import { painted } from "./painted";
import { IssueId, IssueView, type IssuePageData } from "./IssueView";
import { actionsMenu } from "./menus";
import { useLive } from "./useLive";
import { color, space } from "luic/tokens.stylex";

export const IssuePage = observer(function IssuePage() {
  const { slug = "" } = useParams();
  // Its plan and result, which a session writes.
  const { data, error, reload } = usePage<IssuePageData>(`/api/page/issue/${slug}`, `${issues.files.get(slug) ?? 0}`);
  const scroll = useRef<HTMLDivElement>(null);
  // The issue on screen stays until the next one's data is in, as the old pages' soft refresh did: moving between
  // issues never shows an empty page.
  const shown = data;
  const shownSlug = shown?.issue.slug;

  useEffect(() => { scroll.current?.scrollTo(0, 0); }, [shownSlug]);
  useEffect(() => { if (shown) document.title = `${shown.issue.title} · rein`; }, [shown]);
  useLive(shown, reload);
  useRead(shownSlug ?? "");

  const p = shown && painted(shown.issue);
  const current = ID.test(slug) ? issues.slugOfId(slug) : null, session = issues.sessionOf(current ?? slug);
  if (session) return <Navigate to={`/sessions/${session}`} replace />;
  if (current) return <Navigate to={`/issue/${current}`} replace />;
  const id = p && issues.idOf(p.slug);
  return (
    <>
      <Bar
        crumb={shown && p ? (
          <>
            {shown.trail.map((a) => (<Fragment key={a.slug}><BarLink crumb to={`/issue/${a.slug}`}>{a.title}</BarLink><BarSep /></Fragment>))}
            <BarCrumb>{id && <IssueId id={id} />}{p.title}</BarCrumb>
          </>
        ) : null}
        tools={
          <BarMore title="Actions"
            onClick={(e) => { if (shown && p && !toggled(e.currentTarget)) actionsMenu(p, { anchor: e.currentTarget }, p.slug); }} />
        }
      />
      <Scroll ref={scroll}>
        {shown ? <IssueView data={shown} parents={false} /> : error ? <p {...stylex.props(s.error)}>{error}</p> : null}
      </Scroll>
    </>
  );
});

const s = stylex.create({
  error: { padding: space["--space-24"], color: color["--text-3"] },
});
