// Linear's Issues page: the page's name in the top bar, with Filter and Display at its right end, over one
// list of every open issue, by priority unless the view says otherwise. Its tabs, Active and Backlog, left on 17 Nov:
// "i'll keep a single list of issues, so no separation between active and backlog" (the user); a filter on status
// keeps either. lists/view.ts remembers the view.
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { Bar } from "../frame/Bar";
import { Listing, Tools, type ListData } from "./parts";
import { useList } from "./useList";

// The Backlog page became All issues on 17 Oct: the view and folded groups this browser kept for it carry over.
for (const name of ["views", "collapsed"]) {
  const kept = JSON.parse(localStorage[name] ?? "{}") as Record<string, unknown>;
  const old = Object.keys(kept).filter((k) => k === "/backlog" || k.startsWith("/backlog "));
  for (const k of old) {
    kept[k.replace("/backlog", "/issues")] ??= kept[k];
    delete kept[k];
  }
  if (old.length) localStorage[name] = JSON.stringify(kept);
}

export const IssuesPage = observer(function IssuesPage() {
  const { data } = useList<ListData>("/issues", "/api/page/issues", (d) => d.view);
  useEffect(() => { document.title = "Issues · desk"; }, []);
  return (
    <>
      <Bar crumb={<span className="bar-title">Issues</span>} tools={data && <Tools view={data.view} />} />
      <div className="scroll">
        {data && <Listing list={data} empty="No open issues." />}
      </div>
    </>
  );
});
