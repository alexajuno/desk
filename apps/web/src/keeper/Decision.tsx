import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { Button } from "../ui/Button";
import { motion, space } from "../ui/tokens.stylex";
import { frame } from "./frame";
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
        <h1 {...stylex.props(frame.title)}>{title}</h1>
        <p {...stylex.props(frame.why)}>{line}</p>
        {decision && (
          <div {...stylex.props(s.buttons)}>
            {decision.said ? <Button type="button" xstyle={s.undo} onClick={() => void keeper.answer(null)}>Undo</Button> : <>
              <Button type="button" variant="primary" onClick={() => void keeper.answer("accept")}>{decision.accept}</Button>
              <Button type="button" onClick={() => void keeper.answer("refuse")}>{decision.refuse}</Button>
            </>}
          </div>
        )}
      </div>
    </section>
  );
});

const enter = stylex.keyframes({ from: { opacity: 0, transform: "translateY(4px)" }, to: { opacity: 1, transform: "none" } });

const s = stylex.create({
  pane: { maxWidth: 560, marginInline: "auto", paddingBlock: 48, paddingInline: space["--space-24"] },
  say: { animationName: enter, animationDuration: motion["--duration-move"], animationTimingFunction: motion["--ease-glide"] },
  buttons: { display: "flex", gap: space["--space-8"], marginTop: space["--space-16"] },
  undo: { marginLeft: -11 },
});
