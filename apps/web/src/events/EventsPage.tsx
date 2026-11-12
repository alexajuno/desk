// The company's event log on one page (/events), newest first: each event with the subject it is about, the role that
// owns it and its day, opening the issue, project or team it is about, and Filter's Team, Role and Kind as the Inbox
// has them. "i also need to be able to jump to any session/agent chat to check and learn how is it doing" (the user, 12 Nov).
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { useLocation } from "react-router";
import { usePage } from "../api/page";
import { go, Go } from "../app/nav";
import { Bar } from "../frame/Bar";
import { listView } from "../lists/current";
import { filterMenu, FilterBar } from "../lists/parts";
import { addressOf, hasView, lastView, remember } from "../lists/view";
import { issues } from "../store/issues";
import { GLYPH } from "../ui/icons";
import { toggled } from "../ui/menu";
import { FILTER_ICON } from "../inbox/actions";
import { listing, KIND_NAMES, ROLE_NAMES, type EventRow } from "./listing";

export const EventsPage = observer(function EventsPage() {
  const { search } = useLocation();
  const { data } = usePage<EventRow[]>("/api/page/events");
  const { rows, view, chips } = listing(issues, data ?? [], (!hasView(search) && lastView("/events")) || search.slice(1));
  // The address says the view drawn, and the Filter menus read it (lists/current.ts).
  const drawn = JSON.stringify(view);
  useEffect(() => {
    listView.set("/events", view);
    remember("/events", view.query);
    const address = addressOf("/events", view.query);
    if (address !== location.pathname + location.search) go(address, { replace: true });
  }, [drawn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => listView.clear(), []);
  useEffect(() => { document.title = "Events · desk"; }, []);
  return (
    <>
      <Bar crumb={<span className="bar-title project-crumb">{GLYPH.steps}Events</span>} tools={
        <button className="view-btn filter-open" type="button" aria-label="Add filter" title="Filter  F"
          onClick={(e) => { if (!toggled(e.currentTarget)) filterMenu({ anchor: e.currentTarget }); }}>{FILTER_ICON}</button>
      } />
      <div className="scroll">
        {data && (
          <div className="page agent-page">
            {chips.length > 0 && <div className="events-filters"><FilterBar list={{ chips }} /></div>}
            {rows.map((e) => {
              const body = (
                <>
                  <span className="pill">{e.subject}</span>
                  <span className="agent-line">{e.line}</span>
                  <span className="spacer" />
                  <span className="muted" title={KIND_NAMES[e.kind] ?? e.kind}>{ROLE_NAMES[e.role] ?? e.role}</span>
                  <span className="date" title={e.at}>{e.at_short}</span>
                </>
              );
              return e.href
                ? <Go key={e.id} className="item project-row agent-event" to={e.href}>{body}</Go>
                : <div key={e.id} className="item project-row agent-event">{body}</div>;
            })}
            {!rows.length && <p className="muted agent-empty">{data.length ? "No events match." : "No events yet. desk records one each time an issue, project or team changes in a way its owner should know."}</p>}
          </div>
        )}
      </div>
    </>
  );
});
