import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { useSplash } from "../app/splash";
import { ListEmpty } from "../lists/parts";
import { IconButton } from "../ui/IconButton";
import { GLYPH } from "../ui/icons";
import { Bar, BarTitle, Scroll } from "../ui/Page";
import { Segment } from "../ui/Segment";
import { color, space, type } from "../ui/tokens.stylex";
import { KeeperView } from "./KeeperView";
import { now } from "./now";
import { life } from "./store";

const dated = (day: string, weekday: boolean) => new Date(`${day}T00:00`).toLocaleDateString("en-GB", { ...(weekday && { weekday: "short" }), day: "numeric", month: "short" });

export const LifePage = observer(function LifePage() {
  useEffect(() => { document.title = "Keeper · desk"; }, []);
  useSplash(!life.known);
  return (
    <>
      <Bar crumb={<BarTitle>Keeper</BarTitle>} tools={life.on && now.data && <Period />} />
      <Scroll xstyle={s.scroll}>{life.on ? <KeeperView /> : life.known && <ListEmpty>Keeper is off. Turn it on in Extensions.</ListEmpty>}</Scroll>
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
      <span role="radiogroup" aria-label="Show" {...stylex.props(s.spans)}>
        <Segment on={!week} onClick={() => now.look("day")}>Day</Segment>
        <Segment on={week} onClick={() => now.look("week")}>Week</Segment>
      </span>
    </span>
  );
});

const s = stylex.create({
  scroll: { containerType: "inline-size" },
  period: { display: "flex", alignItems: "center", gap: space["--space-4"], marginRight: space["--space-4"] },
  date: { marginRight: space["--space-4"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], color: color["--text-1"], whiteSpace: "nowrap" },
  spans: { display: "flex", gap: space["--space-4"], marginLeft: space["--space-8"] },
});
