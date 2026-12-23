import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { Button } from "../ui/Button";
import { color, motion, space, type } from "../ui/tokens.stylex";
import { keeperAt } from "./address";
import { keeper, type Decision as Asked } from "./store";

const words = (d: Asked) => d.said === "accept" ? [d.done, d.after] : d.said === "refuse" ? [d.title, "You said no. It is kept beside what you really do."] : [d.title, d.why];

export const Decision = observer(function Decision({ moved }: { moved?: string }) {
  useEffect(() => { void keeper.load(); }, [moved]);
  const { decision, next } = keeper;
  if (next === null) return null;
  const [title, line] = decision ? words(decision) : ["Nothing to decide now", next];
  return (
    <section {...stylex.props(s.pane)}>
      <div {...stylex.props(s.say)} key={decision?.said ?? "ask"}>
        <h1 {...stylex.props(s.title)}>{title}</h1>
        <p {...stylex.props(s.why)}>{line}</p>
        {decision && (
          <div {...stylex.props(s.buttons)}>
            {decision.said ? <Button type="button" xstyle={s.undo} onClick={() => void keeper.answer(null)}>Undo</Button> : <>
              <Button type="button" variant="primary" onClick={() => void keeper.answer("accept")}>{decision.accept}</Button>
              <Button type="button" onClick={() => void keeper.answer("refuse")}>{decision.refuse}</Button>
            </>}
          </div>
        )}
      </div>
      <a {...stylex.props(s.link)} href={keeperAt()} target="_blank" rel="noreferrer">Open Keeper</a>
    </section>
  );
});

const enter = stylex.keyframes({ from: { opacity: 0, transform: "translateY(4px)" }, to: { opacity: 1, transform: "none" } });

const s = stylex.create({
  pane: { maxWidth: 560, marginInline: "auto", paddingBlock: 48, paddingInline: space["--space-24"] },
  say: { animationName: enter, animationDuration: motion["--duration-move"], animationTimingFunction: motion["--ease-glide"] },
  title: { margin: 0, fontFamily: type["--font-title"], fontSize: type["--font-size-xl"], fontWeight: type["--weight-semibold"], lineHeight: 1.35, color: color["--text-1"] },
  why: { marginTop: space["--space-6"], marginBottom: 0, marginInline: 0, fontSize: type["--font-size-md"], fontWeight: type["--weight-regular"], lineHeight: 1.5, color: color["--text-2"] },
  buttons: { display: "flex", gap: space["--space-8"], marginTop: space["--space-16"] },
  undo: { marginLeft: -11 },
  link: {
    display: "inline-block", marginTop: space["--space-16"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-regular"], lineHeight: "16px",
    color: { default: color["--text-3"], ":hover": color["--text-1"] }, textDecorationLine: "none",
  },
});
