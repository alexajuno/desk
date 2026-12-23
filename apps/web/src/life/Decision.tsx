import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { Button } from "../ui/Button";
import { motion, space } from "../ui/tokens.stylex";
import { frame } from "./frame";
import { now } from "./now";

export const Decision = observer(function Decision() {
  useEffect(() => { void now.load(); }, []);
  const d = now.data, said = now.said;
  if (!d) return null;
  const { decision } = d;
  const title = !decision ? "Nothing to decide now" : said === "accept" ? decision.done : said === "refuse" ? "Staying up" : decision.title;
  const line = !decision ? d.next : said === "accept" ? decision.after : said === "refuse" ? "Noted. It counts in Sunday’s review." : decision.why;
  return (
    <section {...stylex.props(s.pane)}>
      <div {...stylex.props(s.say)} key={said ?? "ask"}>
        <h1 {...stylex.props(frame.title)}>{title}</h1>
        <p {...stylex.props(frame.why)}>{line}</p>
        {decision && (
          <div {...stylex.props(s.buttons)}>
            {said ? <Button type="button" onClick={() => now.answer(null)}>Undo</Button> : <>
              <Button type="button" variant="primary" onClick={() => now.answer("accept")}>{decision.accept}</Button>
              <Button type="button" onClick={() => now.answer("refuse")}>{decision.refuse}</Button>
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
});
