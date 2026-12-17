import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, type ReactNode } from "react";
import { useParams } from "react-router";
import { Go, go } from "../app/nav";
import { useSplash } from "../app/splash";
import { ListEmpty } from "../lists/parts";
import { openSearch } from "../search/SearchBox";
import { Ring } from "../sessions/Dock";
import { ui } from "../store/ui";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { GLYPH, StateIcon } from "../ui/icons";
import { Bar, BarSep, Scroll } from "../ui/Page";
import { sx } from "../ui/sx";
import { color, part, radius, space, type } from "../ui/tokens.stylex";
import { FoodPane, FreedomPane, HoursPane, WeekPane, WISH_STATE, WishPane, YearPane } from "./panes";
import { life, PERCENT, type Page } from "./store";
import { capital } from "./words";

interface Part { id: string; name: string; icon: ReactNode; value: string; pane: ReactNode }

const parts = (d: Page): { title: string; rows: Part[] }[] => [
  { title: "Now", rows: [
    { id: "week", name: "Week", icon: <Ring percent={PERCENT(d.week.spent + d.week.held + d.week.food, d.week.allowance)} />, value: life.says("week"), pane: <WeekPane d={d} /> },
    { id: "food", name: "Food", icon: <Ring percent={PERCENT(d.food.eaten, d.food.day)} />, value: life.says("food"), pane: <FoodPane d={d} /> },
    { id: "hours", name: "Hours", icon: <Ring percent={life.jobPercent} />, value: life.says("hours"), pane: <HoursPane d={d} /> },
  ] },
  { title: "Ahead", rows: [
    { id: "year", name: "This year", icon: GLYPH.calendar, value: life.says("year"), pane: <YearPane d={d} /> },
    { id: "freedom", name: "Freedom", icon: GLYPH.flag, value: life.says("freedom"), pane: <FreedomPane d={d} /> },
  ] },
  { title: "Wishes", rows: d.wishes.map((w) => ({ id: `wish-${w.id}`, name: capital(w.name), icon: <StateIcon state={WISH_STATE[w.say]} />, value: life.wishSays(w), pane: <WishPane w={w} /> })) },
];

const REFRESH = 60_000;

export const LifePage = observer(function LifePage() {
  const { id = "" } = useParams();
  const { data, trouble, on, known } = life;
  useEffect(() => { document.title = "Life · desk"; }, []);
  useEffect(() => {
    if (!on) return;
    const load = () => void life.load();
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, REFRESH);
    window.addEventListener("focus", load);
    return () => { clearInterval(timer); window.removeEventListener("focus", load); };
  }, [on]);
  const groups = data ? parts(data) : [], rows = groups.flatMap((g) => g.rows);
  const lost = Boolean(data && id && !rows.some((r) => r.id === id));
  useEffect(() => { if (lost) go("/life", { replace: true }); }, [lost]);
  useSplash(!known || (on && !data && !trouble));
  if (!on || !data) {
    const why = !known ? "" : !on ? "Life is off. It shows here once its extension is on and life-calc runs." : trouble;
    return <><Bar crumb={<span {...stylex.props(s.barName)}>Life</span>} /><Scroll>{why && <ListEmpty>{why}</ListEmpty>}</Scroll></>;
  }
  const open = rows.find((r) => r.id === id) ?? rows[0];
  return (
    <>
      <Bar split
        crumb={<><span {...stylex.props(s.barHead)}><Go {...stylex.props(s.barName)} to="/life">Life</Go></span>
          <span {...stylex.props(s.crumb, !id && s.unpicked)}><BarSep xstyle={s.sep} />{open.name}</span></>}
        tools={<Button type="button" title="Can I buy this?  B" onClick={() => openSearch(undefined, { life: "buy" })}>Can I buy…</Button>} />
      <Scroll clip>
        <div {...stylex.props(s.split)}>
          <div {...sx("life-list", s.list, Boolean(id) && s.away)}>
            {groups.map((g) => (
              <section key={g.title}>
                <h3 {...stylex.props(s.head)}>{g.title}{g.title === "Wishes" && <IconButton size="sm" label="Add a wish" title="Add a wish  B" icon={GLYPH.plus} xstyle={s.add} onClick={() => openSearch(undefined, { life: "buy" })} />}</h3>
                {g.rows.map((r) => (
                  <Go key={r.id} to={`/life/${r.id}`} data-key={r.id} onMouseMove={() => { if (ui.focused !== r.id) ui.focus(r.id, true); }}
                    {...sx("item", s.row, ui.focused === r.id && s.focus, open.id === r.id && (id ? s.selected : s.selectedWide))}>
                    <span {...stylex.props(s.icon)}>{r.icon}</span><span {...stylex.props(s.name)}>{r.name}</span><span {...stylex.props(s.value)}>{r.value}</span>
                  </Go>
                ))}
              </section>
            ))}
          </div>
          <div {...stylex.props(s.open, !id && s.away)} key={open.id}>{open.pane}</div>
        </div>
      </Scroll>
    </>
  );
});

const NARROW = "@media (max-width: 769px)";

const s = stylex.create({
  barHead: { flex: "none", display: "flex", alignItems: "center", boxSizing: "border-box", width: { default: "calc(var(--inbox-list) - 8px)", [NARROW]: "auto" } },
  barName: {
    textDecorationLine: "none", fontFamily: type["--font-title"], fontSize: part["--bar-title-size"], fontWeight: part["--bar-title-weight"], letterSpacing: part["--bar-title-spacing"],
    color: { default: color["--text-1"], [NARROW]: color["--text-2"] },
  },
  crumb: { display: "flex", alignItems: "center", gap: space["--space-8"], minWidth: 0, color: color["--text-1"], whiteSpace: "nowrap" },
  unpicked: { display: { default: "flex", [NARROW]: "none" } },
  sep: { display: { default: "none", [NARROW]: "inline" } },
  split: { display: "grid", gridTemplateColumns: { default: "var(--inbox-list) minmax(0, 1fr)", [NARROW]: "minmax(0, 1fr)" }, height: "100%" },
  list: {
    overflow: "auto", paddingBlock: space["--space-8"], paddingInline: space["--space-10"], borderRightWidth: { default: 1, [NARROW]: 0 }, borderRightStyle: "solid", borderRightColor: color["--border-1"],
    fontFamily: type["--font"], fontVariantNumeric: "tabular-nums",
  },
  away: { display: { default: null, [NARROW]: "none" } },
  open: { overflow: "auto", minWidth: 0, containerType: "inline-size" },
  head: {
    display: "flex", alignItems: "center", height: 28, marginTop: space["--space-10"], marginInline: space["--space-8"], marginBottom: space["--space-2"],
    fontSize: type["--font-size-xs"], fontWeight: type["--weight-medium"], color: color["--text-3"],
  },
  add: { marginLeft: "auto", marginRight: -4 },
  row: {
    display: "flex", alignItems: "center", gap: space["--space-10"], height: 40, marginBottom: 2, paddingInline: space["--space-8"], borderRadius: radius["--radius-field"], textDecorationLine: "none",
    fontSize: type["--font-size-sm"], color: color["--text-1"], backgroundColor: { default: null, ":hover": color["--bg-raised"] },
  },
  focus: { backgroundColor: color["--row-hover"] },
  selected: { backgroundColor: color["--bg-raised"] },
  selectedWide: { backgroundColor: { default: color["--bg-raised"], [NARROW]: "transparent" } },
  icon: { flex: "none", display: "grid", placeItems: "center", width: 16, color: color["--text-2"] },
  name: { minWidth: 0, flexShrink: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: type["--weight-medium"] },
  value: { flex: "none", marginLeft: "auto", paddingLeft: space["--space-10"], color: color["--text-2"], whiteSpace: "nowrap" },
});
