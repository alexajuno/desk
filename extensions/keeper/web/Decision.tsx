import * as stylex from "@stylexjs/stylex";
import { useEffect } from "react";
import { Button, toast, useStore } from "luic";
import { color, motion, space, type } from "luic/tokens.stylex";
import { Go } from "@desk/app/nav";
import { answer, type Decision, decision, HOME, load, next } from "./page";

const words = (d: Decision) => d.said === "accept" ? [d.done, d.after] : d.said === "refuse" ? [d.title, "You said no. It is kept beside what you really do."] : [d.title, d.why];
const say = (d: Decision, said: Decision["said"]) => void answer(d.id, said).catch((error: Error) => toast(error.message));

export function Asked({ moved }: { moved?: string }) {
  const d = useStore(decision), then = useStore(next);
  useEffect(() => void load(), [moved]);
  if (then === null) return null;
  const [title, line] = d ? words(d) : ["Nothing to decide now", then];
  return (
    <section {...stylex.props(s.pane)}>
      <div {...stylex.props(s.say)} key={d?.said ?? "ask"}>
        <h1 {...stylex.props(s.title)}>{title}</h1>
        <p {...stylex.props(s.why)}>{line}</p>
        {d && (
          <div {...stylex.props(s.buttons)}>
            {d.said ? <Button type="button" xstyle={s.undo} onClick={() => say(d, null)}>Undo</Button> : <>
              <Button type="button" variant="primary" onClick={() => say(d, "accept")}>{d.accept}</Button>
              <Button type="button" onClick={() => say(d, "refuse")}>{d.refuse}</Button>
            </>}
          </div>
        )}
      </div>
      <Go {...stylex.props(s.link)} to={`${HOME}/`}>Open Keeper</Go>
    </section>
  );
}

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
