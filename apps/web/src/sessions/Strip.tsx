// One line on the composer's top edge for what runs beside the chat: its task list, its teammates and the subagents and
// shells running now, each a part shown only when it has something, whose list opens over the conversation only on a
// click. "the tasks and the teammates view are blocking the view of the main chat. it takes even half of the screen",
// then "on top of the composer is best, because composer itself doesn't have space anymore" (the user, 8 Dec).
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect, useRef, type ReactNode } from "react";
import { StripPart } from "luic";
import { frontOf, Mark, TaskList, type PlanStep } from "./Progress";
import { prime } from "../api/page";
import { keyOf } from "../lib/keys";
import { waits as allWaits } from "../store/waits";
import { GLYPH, small } from "../ui/icons";
import { media } from "luic/media.stylex";
import { sx } from "../ui/sx";
import { phone } from "../lib/phone";
import { color, radius, shadow, space, type } from "luic/tokens.stylex";
import { counted, kindsOf, RunningList } from "./Dock";
import type { LiveSession } from "./live";
import type { Teammates } from "./mates";
import { TeammatesList } from "./Teammates";
import { due } from "./time";
import { waitsUrl } from "./waits";
import { WaitsList } from "./WaitsList";

export type Part = "tasks" | "mates" | "running" | "waits";

interface Props {
  s: LiveSession;
  steps: PlanStep[];
  live: boolean;
  mates: Teammates | null;
  open: Part | null;
  setOpen: (part: Part | null) => void;
}

// Ctrl B, Claude Code's key for what runs in the background: a click on the strip's Running part, which closes it too.
export function pressRunning(held: boolean) {
  const part = [...document.querySelectorAll<HTMLElement>("[data-part=running]")].find((el) => el.checkVisibility());
  if (part && !held) part.click();
  return Boolean(part);
}

export const Strip = observer(function Strip({ s, steps, live, mates, open, setOpen }: Props) {
  const waits = allWaits()[s.id];
  const has = { tasks: steps.length > 0, mates: Boolean(mates?.list.length), running: s.tasks.length > 0, waits: Boolean(waits && waits.follows + waits.wakes > 0) };
  const on = open && has[open] ? open : null;
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open && !on) setOpen(null); }, [open, on]);
  useEffect(() => { if (has.waits) void prime(waitsUrl(s.id)); }, [s.id, has.waits]);
  useEffect(() => (on === "mates" ? () => mates?.leave() : undefined), [on, mates]);
  useEffect(() => {
    if (!on) return;
    const escape = (e: KeyboardEvent) => {
      if (keyOf(e) !== "Escape" || e.isComposing) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setOpen(null);
    };
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(null); };
    addEventListener("keydown", escape, true);
    addEventListener("pointerdown", outside, true);
    return () => {
      removeEventListener("keydown", escape, true);
      removeEventListener("pointerdown", outside, true);
    };
  }, [on]);
  const first = (["tasks", "mates", "running", "waits"] as const).find((name) => has[name]);
  if (!first) return null;

  const part = (name: Part, title: string, body: ReactNode, key = "") => (
    <StripPart on={on === name} after={name !== first} wide={name === "tasks"} title={key ? `${title}  ${key}` : title} aria-label={name === "tasks" ? undefined : title} aria-expanded={on === name} data-part={name}
      onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(on === name ? null : name)}>{body}</StripPart>
  );

  const tasks = () => {
    const front = frontOf(steps), step = steps[front] ?? steps[steps.length - 1];
    return part("tasks", "Tasks", <>
      <Mark s={step} live={live} xstyle={st.mark} />
      <span {...stylex.props(st.count)}>{steps.filter((x) => x.state === "done").length}/{steps.length}</span>
      {front >= 0 && <span {...stylex.props(st.title)}>{step.title}</span>}
    </>);
  };

  const teammates = () => {
    const working = mates!.working, idle = mates!.list.length - working;
    const said = [working && `${working} working`, idle && `${idle} idle`].filter(Boolean).join(", ");
    return part("mates", `Teammates: ${said}`, <Kind icon={small(GLYPH.mates)} count={working || idle} idle={!working} />);
  };

  const running = () => part("running", `Running: ${counted(s)}`, (
    <span {...stylex.props(st.kinds)}>{kindsOf(s).map((k) => <Kind key={k.kind} icon={k.icon} count={k.count} />)}</span>
  ), "Ctrl B");

  const waiting = () => {
    const { follows, wakes, next } = waits!;
    const said = [follows && `follows ${follows}`, wakes && (next ? `wakes ${due(next)}` : "has a wake")].filter(Boolean).join(", ");
    return part("waits", `This chat ${said}`, (
      <span {...stylex.props(st.kinds)}>
        {follows > 0 && <Kind icon={small(GLYPH.bell)} count={follows} />}
        {wakes > 0 && <Kind icon={small(GLYPH.clock)} count={wakes} />}
      </span>
    ));
  };

  const parts = <>{has.tasks && tasks()}{has.mates && teammates()}{has.running && running()}{has.waits && waiting()}</>;
  return (
    <div {...stylex.props(st.strip)} ref={root}>
      {phone.matches ? <div {...stylex.props(st.parts)}>{parts}</div> : parts}
      {on && (
        <div {...sx("strip-pop", st.pop, on === "tasks" && st.popTasks)}>
          {on === "tasks" ? <TaskList steps={steps} live={live} />
            : on === "mates" ? <TeammatesList mates={mates!} />
            : on === "waits" ? <WaitsList session={s.id} />
            : <RunningList s={s} picked={() => setOpen(null)} />}
        </div>
      )}
    </div>
  );
});

function Kind({ icon, count, idle }: { icon: ReactNode; count: number; idle?: boolean }) {
  return <span {...stylex.props(st.kind, idle && st.idle)}>{icon}<span {...stylex.props(st.count, idle && st.idle)}>{count}</span></span>;
}

const rise = stylex.keyframes({ from: { opacity: 0, transform: "translateY(4px)" }, to: { opacity: 1, transform: "none" } });

const st = stylex.create({
  parts: {
    display: "flex",
    position: "absolute",
    bottom: "calc(100% + 12px)",
    left: 0,
    alignItems: "center",
    boxSizing: "border-box",
    height: 40,
    maxWidth: "calc(50% - 32px)",
    overflowX: "auto",
    paddingInline: 2,
    borderRadius: radius["--radius-pill"],
    backgroundColor: color["--btn"],
    boxShadow: `0 0 0 0.5px ${color["--ring-btn"]}, ${shadow["--shadow-pop"]}`,
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    lineHeight: "18px",
    fontVariantNumeric: "tabular-nums",
    color: color["--text-3"],
    whiteSpace: "nowrap",
  },
  strip: {
    display: { default: "flex", [media.phone]: "contents" },
    alignItems: "center",
    boxSizing: "border-box",
    height: 28,
    marginTop: -10,
    marginRight: -8,
    marginBottom: 10,
    marginLeft: -12,
    paddingBlock: 0,
    paddingInline: 5,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: color["--border-2"],
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-regular"],
    lineHeight: "18px",
    fontVariantNumeric: "tabular-nums",
    color: color["--text-3"],
    whiteSpace: "nowrap",
  },
  mark: { height: 16 },
  count: { flex: "none", fontWeight: type["--weight-medium"], color: color["--text-1"] },
  title: { display: { default: null, [media.phone]: "none" }, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", color: color["--text-1"] },
  kinds: { display: "inline-flex", alignItems: "center", gap: space["--space-10"] },
  kind: { display: "inline-flex", alignItems: "center", gap: space["--space-4"] },
  idle: { color: color["--text-4"] },
  pop: {
    position: "absolute",
    left: -1,
    right: -1,
    bottom: { default: "calc(100% + 7px)", [media.phone]: "calc(100% + 60px)" },
    boxSizing: "border-box",
    maxHeight: "50dvh",
    overflowY: "auto",
    overscrollBehavior: "contain",
    padding: 3,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--border-pop"],
    borderRadius: 12,
    backgroundColor: color["--bg-pop"],
    boxShadow: shadow["--shadow-pop"],
    animationName: { default: rise, [media.still]: "none" },
    animationDuration: { default: "0.12s", [media.still]: "0s" },
    animationTimingFunction: "ease",
  },
  popTasks: { padding: 11 },
});
