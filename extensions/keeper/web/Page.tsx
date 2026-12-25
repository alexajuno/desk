import * as stylex from "@stylexjs/stylex";
import { useEffect } from "react";
import { useLocation } from "react-router";
import { BarPill, Button, Card, GLYPH, IconButton, Scroll, tipOf, useStore } from "luic";
import { media } from "luic/media.stylex";
import { color, motion, space, type } from "luic/tokens.stylex";
import { BarApps } from "@desk/frame/Apps";
import { Bar, BarTitle } from "@desk/ui/Page";
import { Analytics } from "./Analytics";
import { Calendar } from "./Calendar";
import { DO } from "./commands";
import { Money, Runway } from "./Money";
import { arrive, cash, fault, load, look, page, PHONE, place, present, report, watch } from "./page";
import { Find, finding, Payments, Sum } from "./Payments";
import { FilterBar, Tools } from "./Tools";
import { useMedia } from "./view";
import { Waiting } from "./Waiting";
import { Wishes } from "./Wishes";
import { period, said } from "./words";

function useShown() {
  const { view } = useStore(place), hours = useStore(page), found = useStore(cash), told = useStore(report), phone = useMedia(PHONE);
  if (view === "money") return found && { of: "month", dates: said(`${found.month}-01`, { month: phone ? "short" : "long", year: "numeric" }), here: found.present, last: found.present };
  if (view === "time") return hours && { of: hours.span as string, dates: period(hours.span, hours.from, hours.to), here: present(hours), last: false };
  if (view === "analytics") return told && { of: told.span as string, dates: period(told.span, told.from, told.to), here: present(told), last: present(told) };
  return { of: null, dates: DO[view].name, here: true, last: true };
}

export function KeeperPage() {
  const { pathname } = useLocation();
  const { view } = useStore(place), hours = useStore(page), found = useStore(cash), told = useStore(report), wrong = useStore(fault), shown = useShown(), phone = useMedia(PHONE), own = view === "money" || view === "payments", seeks = useStore(finding) && view === "payments";
  useEffect(() => arrive(pathname), [pathname]);
  useEffect(watch, []);
  useEffect(() => { document.title = shown ? `${shown.dates}, Keeper` : "Keeper"; }, [shown?.dates]);
  const tabs = (
    <span role="tablist" aria-label="Money" {...stylex.props(s.pills)}>
      {(["money", "payments"] as const).map((name) => <BarPill key={name} role="tab" aria-selected={view === name} on={view === name} title={tipOf(DO[name])} onClick={() => look(name)}>{name === "money" ? "Overview" : "Payments"}</BarPill>)}
    </span>
  );
  return (
    <>
      <Bar tools={<>{view === "payments" && !(seeks && phone) && <Sum />}<Tools /><IconButton label={DO.add.name} title={tipOf(DO.add)} icon={GLYPH.plus} onClick={DO.add.run} /></>}
        crumb={<>
          {!seeks && <BarApps />}
          {own && !phone && tabs}
          {seeks && <Find />}
          {shown && view !== "payments" && <BarTitle xstyle={s.dates}>{shown.dates}</BarTitle>}
          {shown?.of && (
            <span {...stylex.props(s.steps)}>
              <IconButton size="sm" round label={`The ${shown.of} before`} title={`The ${shown.of} before  ←`} icon={GLYPH.left} onClick={DO.before.run} />
              <IconButton size="sm" round label={`The ${shown.of} after`} title={`The ${shown.of} after  →`} icon={GLYPH.right} disabled={shown.last} onClick={DO.after.run} />
              {!shown.here && !(phone && own) && <Button size="sm" title={tipOf(DO.now)} onClick={DO.now.run}>Today</Button>}
            </span>
          )}
        </>} />
      {own && phone && <div {...stylex.props(s.under)}>{tabs}</div>}
      <Waiting />
      <FilterBar />
      {wrong && <Card xstyle={s.fault}><span role="alert">{wrong}</span><Button onClick={() => void load()}>Try again</Button></Card>}
      <div {...stylex.props(s.body)}>
        {view === "time" ? (hours && <main key={hours.span} {...stylex.props(s.whole, s.appears)}><Calendar page={hours} /></main>) : (
          <Scroll key={view} xstyle={s.appears}>
            <main {...stylex.props(s.page, view !== "wishes" && s.reading)}>{view === "wishes" ? <Wishes /> : view === "payments" ? <Payments /> : view === "analytics" ? told && <Analytics r={told} /> : found && (view === "money" ? <Money d={found} /> : <Runway d={found} />)}</main>
          </Scroll>
        )}
      </div>
    </>
  );
}

const appears = stylex.keyframes({ from: { opacity: 0, translate: "0 6px" } });

const s = stylex.create({
  under: { display: "flex", flex: "none", alignItems: "center", height: 44, paddingInline: space["--space-12"] },
  body: { display: "flex", flex: 1, minHeight: 0 },
  whole: { flex: 1, minWidth: 0, minHeight: 0 },
  appears: { animationName: { default: appears, [media.still]: "none" }, animationDuration: "0.24s", animationTimingFunction: motion["--ease-glide"] },
  steps: { display: "flex", alignItems: "center", gap: space["--space-2"] },
  pills: { display: "flex", flex: "none", gap: space["--space-6"], marginRight: space["--space-4"] },
  dates: { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" },
  fault: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: space["--space-12"], flex: "none", margin: space["--space-12"], fontSize: type["--font-size-sm"], color: color["--text-1"] },
  page: { display: "flex", flexDirection: "column", gap: space["--space-12"], boxSizing: "border-box", padding: space["--space-12"], paddingBottom: space["--space-24"] },
  reading: { width: "100%", maxWidth: 1080, marginInline: "auto" },
});
