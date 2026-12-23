import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { useParams } from "react-router";
import { go } from "../app/nav";
import { useSplash } from "../app/splash";
import { ListEmpty } from "../lists/parts";
import { IconButton } from "../ui/IconButton";
import { GLYPH } from "../ui/icons";
import { media } from "../ui/media.stylex";
import { Bar, BarTitle, Scroll } from "../ui/Page";
import { Segment } from "../ui/Segment";
import { color, space, type } from "../ui/tokens.stylex";
import { newSession } from "../sessions/Dock";
import { MoneyView } from "./MoneyView";
import { now } from "./now";
import { keeper } from "./store";
import { TimeView } from "./TimeView";

const dated = (day: string, weekday: boolean) => new Date(`${day}T00:00`).toLocaleDateString("en-GB", { ...(weekday && { weekday: "short" }), day: "numeric", month: "short" });

export const KeeperPage = observer(function KeeperPage() {
  const money = useParams().id === "money";
  useEffect(() => { document.title = `${money ? "Money" : "Time"} · Keeper · desk`; }, [money]);
  useSplash(!keeper.known);
  const period = !money && keeper.on && now.data;
  return (
    <>
      <Bar crumb={<BarTitle xstyle={s.title}>Keeper</BarTitle>} tools={keeper.on && <>
        {period && <span {...stylex.props(s.wide)}><Period /></span>}
        <IconButton label="Tell keeper" icon={GLYPH.chat} onClick={() => void newSession("@keeper ")} />
      </>}>
        <span role="radiogroup" aria-label="Page" {...stylex.props(s.picks)}>
          <Segment on={!money} onClick={() => go(`/keeper${location.search}`)}>Time</Segment>
          <Segment on={money} onClick={() => go(`/keeper/money${location.search}`)}>Money</Segment>
        </span>
      </Bar>
      <Scroll xstyle={s.scroll}>
        {keeper.on ? <>
          {period && <div {...stylex.props(s.narrow)}><Period /></div>}
          {money ? <MoneyView /> : <TimeView />}
        </> : keeper.known && <ListEmpty>Keeper is off. Turn it on in Extensions.</ListEmpty>}
      </Scroll>
    </>
  );
});

const Period = observer(function Period() {
  const days = now.data!.days, week = now.span === "week";
  return (
    <span {...stylex.props(s.period)}>
      <span {...stylex.props(s.date)}>{week ? `${dated(days[0].day, false)} to ${dated(days[now.last].day, false)}` : dated(now.day!.day, true)}</span>
      {!week && <>
        <IconButton label="The day before" icon={GLYPH.left} disabled={now.index === 0} onClick={() => now.pick(now.index - 1)} />
        <IconButton label="The day after" icon={GLYPH.right} disabled={now.isToday} onClick={() => now.pick(now.index + 1)} />
      </>}
      <span role="radiogroup" aria-label="Show" {...stylex.props(s.picks, s.spans)}>
        <Segment on={!week} onClick={() => now.look("day")}>Day</Segment>
        <Segment on={week} onClick={() => now.look("week")}>Week</Segment>
      </span>
    </span>
  );
});

const s = stylex.create({
  scroll: { containerType: "inline-size" },
  title: { marginRight: space["--space-8"] },
  wide: { display: { default: "contents", [media.phone]: "none" } },
  narrow: { display: { default: "none", [media.phone]: "block" }, paddingTop: space["--space-12"], paddingInline: space["--space-16"] },
  period: { display: "flex", alignItems: "center", gap: space["--space-4"], marginRight: { default: space["--space-4"], [media.phone]: 0 } },
  date: { marginRight: space["--space-4"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], color: color["--text-1"], whiteSpace: "nowrap" },
  picks: { display: "flex", gap: space["--space-4"] },
  spans: { marginLeft: { default: space["--space-8"], [media.phone]: "auto" } },
});
