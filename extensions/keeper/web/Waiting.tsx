import * as stylex from "@stylexjs/stylex";
import { useState } from "react";
import { BareButton, Button, GLYPH, toast, useStore } from "luic";
import { media } from "luic/media.stylex";
import { color, space, type } from "luic/tokens.stylex";
import { answer, type Decision, decision, place, type View } from "./page";

const ICONS: Record<string, keyof typeof GLYPH> = { tonight: "dark", allocation: "sliders", capital: "wallet" };

export const waiting = (): View | null => { const d = decision.get(); return d && d.said === null ? (d.kind === "capital" ? "runway" : "time") : null; };

export function Waiting() {
  const d = useStore(decision), { view } = useStore(place);
  return d && waiting() === view ? <Asked key={d.id} d={d} /> : null;
}

function Asked({ d }: { d: Decision }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const say = (said: "accept" | "refuse") => {
    setBusy(true);
    answer(d.id, said).then(
      () => toast(said === "accept" ? d.done : d.refuse, { label: "Undo", kbd: "Ctrl Z", run: () => answer(d.id, null).catch((error: Error) => toast(error.message)) }),
      (error: Error) => { setBusy(false); toast(error.message); },
    );
  };
  return (
    <section aria-label="Waiting for you" {...stylex.props(s.row)}>
      <BareButton aria-expanded={open} title={open ? undefined : "Why"} onClick={() => setOpen(!open)} xstyle={s.says}>
        <span {...stylex.props(s.icon)}>{GLYPH[ICONS[d.kind] ?? "bell"]}</span><span {...stylex.props(s.title)}>{d.title}</span>
      </BareButton>
      <span {...stylex.props(s.acts)}>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => say("refuse")}>{d.refuse}</Button>
        <Button size="sm" disabled={busy} onClick={() => say("accept")}>{d.accept}</Button>
      </span>
      {open && <div {...stylex.props(s.under)}><p {...stylex.props(s.why)}>{d.why}</p></div>}
    </section>
  );
}

const s = stylex.create({
  row: {
    boxSizing: "border-box", display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: space["--space-12"], flex: "none", minHeight: 40, paddingBlock: space["--space-6"], paddingInline: space["--space-16"],
    borderBottomWidth: 1, borderBottomStyle: "solid", borderBottomColor: color["--hairline"], fontSize: type["--font-size-sm"], color: color["--text-2"],
  },
  says: { flex: "1 1 240px", minWidth: 0, gap: space["--space-8"], whiteSpace: "normal" },
  icon: { flex: "none", display: "grid", color: color["--accent"] },
  title: { fontWeight: type["--weight-medium"], color: color["--text-1"] },
  acts: { display: "flex", gap: space["--space-4"], marginLeft: { default: "auto", [media.phone]: 18 } },
  under: { flexBasis: "100%" },
  why: { maxWidth: 640, marginTop: space["--space-2"], marginBottom: space["--space-4"], marginInline: 24, lineHeight: "20px", color: color["--text-3"] },
});
