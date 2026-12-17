import { observer } from "mobx-react-lite";
import { openSearch } from "../search/SearchBox";
import { newSession, Ring } from "../sessions/Dock";
import { Button } from "../ui/Button";
import { FieldChip } from "../ui/Chip";
import { GLYPH, StateIcon, TICK } from "../ui/icons";
import { openMenu, toggled } from "../ui/menu";
import { Switch } from "../ui/Switch";
import { Curve } from "./Curve";
import { Answer, Edit, Fact, Legend, LegendEnd, LegendPart, Pane, Section, Split } from "./parts";
import { amount } from "./read";
import { life, PERCENT, type NumberName, type Page, type Wish } from "./store";
import { capital, dateText, dayText, kcal, money, monthText, named, time, yearsSooner } from "./words";

type Shown = { d: Page };

function weekTitle({ week: w, today }: Page) {
  if (w.free === null) return `Your week starts on ${dateText(w.starts, today)}`;
  if (w.left! < 0) return `${money(-w.left!)} over this week`;
  return w.free ? `${money(w.free)} free until Sunday` : "Nothing free until Sunday";
}

export const WeekPane = observer(function WeekPane({ d }: Shown) {
  const w = d.week, whole = Math.max(w.allowance, w.spent + w.held + w.food);
  const aWeek = <Edit label="the week's money" text={money(w.a_week)} read={amount} save={(v) => life.set("week", v, w.a_week, "The week")} />;
  return (
    <Pane>
      <Answer title={weekTitle(d)}>{w.started ? undefined : "Until then, buying is written down and nothing is held back."}</Answer>
      {w.started ? (
        <>
          <Split parts={[{ key: "spent", share: w.spent / whole, tone: "full" }, { key: "held", share: (w.held + w.food) / whole, tone: "held" }]} />
          <Legend>
            <LegendPart tone="full">{money(w.spent)} spent</LegendPart>
            <LegendPart tone="held">{money(w.food)} for food to come{w.held > 0 && `, ${money(w.held)} promised`}</LegendPart>
            <LegendEnd>{aWeek} a week</LegendEnd>
          </Legend>
        </>
      ) : <Section><Fact name="To spend">{aWeek} a week</Fact></Section>}
      {w.payments.length > 0 && <Section title="Spent">{w.payments.map((p) => <Fact key={`${p.at} ${p.spent}`} name={p.what} sub={dayText(p.at, d.today)}>{money(p.spent)}</Fact>)}</Section>}
    </Pane>
  );
});

export const FoodPane = observer(function FoodPane({ d }: Shown) {
  const f = d.food, left = f.day - f.eaten, best = f.sizes.find((s) => s.best);
  return (
    <Pane>
      <Answer title={left < 0 ? `${kcal(-left)} over today` : `${kcal(left)} left today`}>{f.fed ? `What you ordered lasts through ${f.fed}.` : "Nothing is ordered for the next meal."}</Answer>
      <Split parts={[{ key: "eaten", share: Math.min(1, f.eaten / f.day), tone: "full" }]} />
      <Legend><LegendPart tone="full">{kcal(f.eaten)} eaten</LegendPart><LegendEnd>{kcal(f.day)} a day</LegendEnd></Legend>
      {f.meals.length > 0 && <Section title="Today">{f.meals.map((m) => <Fact key={m.when} name={capital(m.what)} sub={m.when}>{kcal(m.kcal)}</Fact>)}</Section>}
      <Section title="Next order" about={`at most ${f.most}, eaten within a day`} tools={<Button type="button" size="sm" onClick={() => void newSession(`Order food, ${best?.portions ?? 1} ${best?.portions === 1 ? "portion" : "portions"}.`)}>Order food</Button>}>
        <Fact name="A portion costs"><Edit label="a portion's price" text={money(f.portion)} read={amount} save={(v) => life.set("portion", v, f.portion, "A portion")} /></Fact>
        {f.sizes.map((s) => (
          <Fact key={s.portions} name={`${s.portions} ${s.portions === 1 ? "portion" : "portions"}`} sub={s.voucher ? `${s.voucher} voucher` : undefined} dim={!s.best}>{s.best && TICK}{money(s.each)} each</Fact>
        ))}
      </Section>
    </Pane>
  );
});

const KINDS = [{ kind: "invest", title: "Invest" }, { kind: "sell", title: "Sell" }, { kind: "live", title: "Live" }] as const;

export const HoursPane = observer(function HoursPane({ d }: Shown) {
  const left = life.jobLeft, owing = life.forJob.filter((s) => s.done < s.goal);
  const about = { invest: "raises what an hour is worth", sell: d.hours?.price ? `${money(d.hours.price)} an hour` : "", live: "no price" };
  return (
    <Pane>
      {d.hours ? (
        <Answer title={left > 0 ? `${time(left)} left for a better job` : "The better job had its hours"}>
          {left > 0 ? `${owing.map((s) => `${time(s.goal - s.done)} of ${named(s.name).toLowerCase()}`).join(" and ")}, by Sunday.` : "Nothing left to log this week."}
        </Answer>
      ) : <Answer title="Reading your week">It takes about 15 seconds after a restart.</Answer>}
      <Section title="Today" about="in front of you">
        <Fact name="Laptop">{time(d.day.laptop)}</Fact>
        <Fact name="Phone">{time(d.day.phone)}</Fact>
      </Section>
      {d.hours && KINDS.map(({ kind, title }) => (
        <Section key={kind} title={title} about={about[kind]} tools={kind === "invest" && <Button type="button" size="sm" title="Log hours  L" onClick={() => openSearch(undefined, { life: "hours" })}>Log hours</Button>}>
          {d.hours!.subjects.filter((s) => s.kind === kind).map((s) => (
            <Fact key={s.name} icon={<Ring percent={PERCENT(s.done, s.goal)} />} name={named(s.name)}>{time(s.done)} of {time(s.goal)}</Fact>
          ))}
        </Section>
      ))}
    </Pane>
  );
});

export const YearPane = observer(function YearPane({ d }: Shown) {
  const y = d.year;
  const row = (name: string, field: NumberName, value: number, sub?: string) => (
    <Fact name={name} sub={sub}><Edit label={name.toLowerCase()} text={money(value)} read={amount} save={(v) => life.set(field, v, value, name)} /></Fact>
  );
  return (
    <Pane>
      <Answer title={`${money(life.yearEnd)} saved by December ${d.ahead.first}`}>{money(y.payday)} on every payday, and {money(y.bonuses)} of bonuses in the year.</Answer>
      <Section title="A month">
        {row("Salary", "salary", y.salary, "before tax")}
        <Fact name="Tax and insurance" worked>{money(-y.held)}</Fact>
        {row("Room", "room", y.room)}
        {row("Subscriptions", "subscriptions", y.subscriptions)}
        <Fact name="Everyday" sub={`${money(d.week.a_week)} a week`} worked>{money(y.everyday)}</Fact>
        {row("Saved on payday", "payday", y.payday)}
        <Fact name="Slack" sub="pays for wishes" worked>{money(y.slack)}</Fact>
      </Section>
    </Pane>
  );
});

export const FreedomPane = observer(function FreedomPane({ d }: Shown) {
  const at = d.ahead.lives[life.life], year = life.freeYear, plan = life.planYear;
  const sooner = life.trying && year !== null && plan !== null ? plan - year : 0;
  return (
    <Pane>
      <Answer title={year === null ? `Not free before ${d.ahead.last}` : `Free in ${year}`} tail={sooner > 0 ? yearsSooner(sooner) : undefined} />
      <Legend>
        <FieldChip onClick={(e) => {
          if (toggled(e.currentTarget)) return;
          openMenu({ anchor: e.currentTarget, items: () => d.ahead.lives.map((l, i) => ({ label: capital(l.name), hint: l.month ? `${money(l.month)} a month` : money(l.target), current: i === life.life, run: () => { life.life = i; } })) });
        }}>{GLYPH.home}{capital(at.name)}</FieldChip>
        {at.month !== null && <span>{money(at.month)} a month, for good</span>}
      </Legend>
      <Curve d={d} />
      <Section title="What if" about="turn one on to try it">
        {life.moves.map((m) => (
          <Fact key={m.name} under icon={<Switch small on={life.taken.has(m.name)} aria-label={capital(m.name)} change={() => life.toggle(m)} />} name={capital(m.name)} sub={`${monthText(m.from)}, ${m.hours} hours of work`}>+{money(m.month)} a month</Fact>
        ))}
      </Section>
    </Pane>
  );
});

export const WISH_STATE = { ask: "backlog", wait: "waiting", no: "dropped", buy: "landing" } as const;

export const WishPane = observer(function WishPane({ w }: { w: Wish }) {
  const years = (typed: string) => Number(/\d+(?:\.\d+)?/.exec(typed)?.[0] ?? 0) || null;
  return (
    <Pane>
      <Answer icon={<StateIcon state={WISH_STATE[w.say]} size={18} />} title={capital(w.name)}>{w.reason}</Answer>
      <Section>
        <Fact name="Price"><Edit label="the price" text={money(w.price)} read={amount} save={(price) => life.revalue(w, { price })} /></Fact>
        <Fact name="Lasts"><Edit label="how long it lasts" text={`${w.lasts} ${w.lasts === 1 ? "year" : "years"}`} read={years} save={(lasts) => life.revalue(w, { lasts })} /></Fact>
        <Fact name="Costs" worked>{money(w.cost)} a month</Fact>
        <Fact name="Worth to you"><Edit label="what it is worth a month" text={w.worth === null ? null : money(w.worth)} empty="Set a month’s worth" read={amount} save={(worth) => life.revalue(w, { worth })} />{w.worth !== null && "a month"}</Fact>
        {w.ratio !== null && <Fact name="Value for money" worked>{w.ratio.toFixed(1)}×</Fact>}
        {w.why && <Fact name="For" worked>{w.why}</Fact>}
      </Section>
      <Legend>
        <Button type="button" onClick={() => void life.bought(w)}>Bought it</Button>
        <Button type="button" variant="ghost" onClick={() => void life.drop(w)}>Drop it</Button>
      </Legend>
    </Pane>
  );
});
