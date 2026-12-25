import * as stylex from "@stylexjs/stylex";
import { useState } from "react";
import { BarButton, FilterChip, GLYPH, type MenuItem, openMenu, OptionPicks, OptionRule, OptionsBox, optionsPop, OptionSwitch, type Store, Swatch, tipOf, toggled, useStore, ViewButton, ViewDot } from "luic";
import { space } from "luic/tokens.stylex";
import { DO } from "./commands";
import { display } from "./display";
import { clear, type Filter, filters, pick } from "./filter";
import { askFor, asking, cash, type Line, list, page, payments, place, show, SPANS, USES, wide } from "./page";
import { finding } from "./Payments";
import { fills, lineFills } from "./uses";
import { hours, LINES, money, NAMES, said } from "./words";

type Choice = { key: string; name: string; fill: stylex.StyleXStyles; hint?: string };

const YEAR = 12;
const monthly = () => { const { view } = place.get(); return view === "money" || view === "payments"; };
const monthName = (month: string) => said(`${month}-01`, { month: "long", year: "numeric" });

function choices(): Choice[] {
  if (monthly()) {
    const d = place.get().view === "money" ? cash.get() : null;
    return [...(["food", "shopping", "going_out"] as Line[]).map((line) => ({ key: line, name: LINES[line], fill: lineFills[line], hint: d ? money(d.lines[line]) : undefined })), { key: "unnamed", name: "Unnamed", fill: fills.other, hint: d ? money(d.unnamed) : undefined }];
  }
  const spent = page.get()?.hours;
  return [...USES.map((use) => ({ key: use, name: NAMES[use], fill: fills[use], hint: hours(spent?.[use] ?? 0) })), { key: "event", name: "Google Calendar", fill: fills.event }];
}

const storeOf = (): Store<Filter> | null => (monthly() ? filters.money : place.get().view === "time" ? filters.time : null);
const button = (name: string) => document.querySelector(`[data-tool=${name}]`);

export function openFilter(at: Element | null = button("filter")) {
  const store = storeOf();
  if (!store || !at || toggled(at)) return;
  openMenu({
    anchor: at, end: at.matches("[data-tool]"), filter: "keys", kbd: "F", placeholder: "Filter…", width: 224,
    items: (typed) => {
      const fits = (name: string) => name.toLowerCase().includes(typed.toLowerCase()), { month } = asking.get(), dated = place.get().view === "payments" ? payments.get()?.months ?? [] : [];
      return [
        ...choices().filter((c) => fits(c.name)).map((c): MenuItem => ({
          label: c.name, group: 0, heading: dated.length ? "Budget" : undefined, icon: <Swatch fill={c.fill} />, hint: c.hint, checked: store.get().values.includes(c.key), run: () => pick(store, c.key), toggle: () => pick(store, c.key),
        })),
        ...dated.filter((m) => fits(monthName(m))).slice(0, YEAR).map((m): MenuItem => ({ label: monthName(m), group: 1, heading: "Month", icon: GLYPH.calendar, checked: m === month, run: () => askFor({ month: m === month ? null : m }) })),
      ];
    },
  });
}

export function openDisplay() {
  const at = button("display");
  if (!at || toggled(at)) return;
  openMenu({ anchor: at, end: true, xstyle: optionsPop.box, items: () => [], render: () => <Options /> });
}

function arrange(to: Partial<typeof display.usual>) {
  display.set(to);
  void list();
}

function Options() {
  const { view, span } = useStore(place), d = useStore(display.store);
  if (view === "payments") return (
    <OptionsBox onReset={() => arrange(display.usual)}>
      <OptionPicks label="Group by" value={d.by} onPick={(by) => arrange({ by })} options={[{ key: "day", name: "By day" }, { key: "week", name: "By week" }, { key: "line", name: "By budget" }, { key: "none", name: "No groups" }]} />
      <OptionPicks label="Order" value={d.order} onPick={(order) => arrange({ order })} options={[{ key: "newest", name: "Newest first" }, { key: "largest", name: "Largest first" }]} />
    </OptionsBox>
  );
  if (view === "analytics") return (
    <OptionsBox>
      <OptionPicks label="Span" value={wide(span)} onPick={show} options={SPANS.filter((key) => key !== "day").map((key) => ({ key, name: DO[key].name, title: tipOf(DO[key]) }))} />
    </OptionsBox>
  );
  return (
    <OptionsBox onReset={() => { display.set(display.usual); show("week"); }}>
      <OptionPicks label="Span" value={span} onPick={show} options={SPANS.map((key) => ({ key, name: DO[key].name, title: tipOf(DO[key]) }))} />
      <OptionRule />
      {span === "week" && <OptionSwitch label="Weekends" on={d.weekends} change={(weekends) => display.set({ weekends })} />}
      <OptionSwitch label="Sleep" on={d.sleep} change={(sleep) => display.set({ sleep })} />
      <OptionSwitch label="Google Calendar" on={d.events} change={(events) => display.set({ events })} />
    </OptionsBox>
  );
}

function changed(view: string, d: typeof display.usual) {
  const keys = view === "payments" ? (["by", "order"] as const) : (["weekends", "sleep", "events"] as const);
  return keys.some((k) => d[k] !== display.usual[k]);
}

export function Tools() {
  const { view } = useStore(place), d = useStore(display.store), { month } = useStore(asking), own = view === "money" || view === "payments", filter = useStore(filters[own ? "money" : "time"]), seeks = useStore(finding);
  const narrows = own || view === "time", shapes = view === "time" || view === "payments";
  return (
    <>
      {view === "payments" && !seeks && <ViewButton aria-label={DO.find.name} title={tipOf(DO.find)} onClick={DO.find.run}>{GLYPH.search}</ViewButton>}
      {narrows && <ViewButton data-tool="filter" aria-label="Filter" title={tipOf(DO.filter)} on={filter.values.length > 0 || (view === "payments" && month !== null)} onClick={() => openFilter()}>{GLYPH.filter}</ViewButton>}
      {(shapes || view === "analytics") && <ViewButton data-tool="display" aria-label="Display options" title={tipOf(DO.display)} onClick={openDisplay}>{GLYPH.sliders}<ViewDot hidden={!shapes || !changed(view, d)} /></ViewButton>}
    </>
  );
}

export function FilterBar() {
  const { view } = useStore(place), { month } = useStore(asking), own = view === "money" || view === "payments", store = filters[own ? "money" : "time"], filter = useStore(store);
  const now = { ...filter, month: view === "payments" ? month : null }, on = (own || view === "time") && (filter.values.length > 0 || now.month !== null);
  const [last, setLast] = useState(now);
  if (on && (last.values !== now.values || last.not !== now.not || last.month !== now.month)) setLast(now);
  const { not, values, month: dated } = on ? now : last, all = choices().filter((c) => values.includes(c.key));
  return (
    <div inert={!on} {...stylex.props(s.fold, on && s.open)}>
      <div {...stylex.props(s.clip)}>
        <div {...stylex.props(s.bar)}>
          {all.length > 0 && <FilterChip label={own ? "Budget" : "Use"} op={not ? "is not" : all.length > 1 ? "is any of" : "is"} opTitle={not ? "Change to is" : "Change to is not"} onOp={() => store.set({ not: !not, values })}
            icons={<span {...stylex.props(s.marks)}>{all.map((c) => <Swatch key={c.key} fill={c.fill} />)}</span>} values={all.length < 3 ? all.map((c) => c.name).join(", ") : `${all.length} ${own ? "budgets" : "uses"}`} valuesTitle="Change the filter"
            onValues={(e) => openFilter(e.currentTarget)} onRemove={() => clear(store)} />}
          {dated && <FilterChip label="Month" op="is" opTitle="Change the month" onOp={() => openFilter()} values={monthName(dated)} valuesTitle="Change the month" onValues={(e) => openFilter(e.currentTarget)} onRemove={() => askFor({ month: null })} />}
          <BarButton xstyle={s.clear} onClick={() => { clear(store); if (dated) askFor({ month: null }); }}>Clear</BarButton>
        </div>
      </div>
    </div>
  );
}

const s = stylex.create({
  fold: { display: "grid", flex: "none", gridTemplateRows: "0fr", opacity: 0, transitionProperty: { default: "grid-template-rows, opacity", "@media (prefers-reduced-motion: reduce)": "none" }, transitionDuration: "0.2s", transitionTimingFunction: "cubic-bezier(0.3, 0.7, 0, 1)" },
  open: { gridTemplateRows: "1fr", opacity: 1 },
  clip: { minHeight: 0, overflow: "hidden" },
  bar: { display: "flex", alignItems: "center", gap: space["--space-6"], height: 40, paddingInline: space["--space-12"] },
  marks: { display: "inline-flex", gap: space["--space-2"] },
  clear: { marginLeft: "auto" },
});
