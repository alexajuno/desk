import * as stylex from "@stylexjs/stylex";
import { useRef, useState, type ReactNode } from "react";
import { keyOf } from "../lib/keys";
import { BareButton } from "../ui/BareButton";
import { media } from "../ui/media.stylex";
import { TextField } from "../ui/TextField";
import { color, motion, radius, space, type } from "../ui/tokens.stylex";

export function Pane({ children }: { children: ReactNode }) {
  return <div {...stylex.props(s.pane)}>{children}</div>;
}

export function Answer({ icon, title, tail, children }: { icon?: ReactNode; title: ReactNode; tail?: ReactNode; children?: ReactNode }) {
  return (
    <div {...stylex.props(s.answer)}>
      <h1 {...stylex.props(s.title)}>{icon}<span>{title}</span>{tail && <span {...stylex.props(s.tail)}>{tail}</span>}</h1>
      {children && <p {...stylex.props(s.line)}>{children}</p>}
    </div>
  );
}

export function Section({ title, about, tools, children }: { title?: string; about?: ReactNode; tools?: ReactNode; children: ReactNode }) {
  return (
    <section {...stylex.props(s.section, !title && s.bare)}>
      {title && <div {...stylex.props(s.head)}><h2 {...stylex.props(s.name)}>{title}</h2>{about && <span {...stylex.props(s.about)}>{about}</span>}<span {...stylex.props(s.tools)}>{tools}</span></div>}
      <ul {...stylex.props(s.list)}>{children}</ul>
    </section>
  );
}

export function Fact({ icon, name, sub, dim, worked, under, onClick, children }: { icon?: ReactNode; name: ReactNode; sub?: ReactNode; dim?: boolean; worked?: boolean; under?: boolean; onClick?: () => void; children?: ReactNode }) {
  const inside = (
    <>
      {icon && <span {...stylex.props(s.icon)}>{icon}</span>}
      <span {...stylex.props(s.what, dim && s.dim)}>{name}</span>
      {sub && <span {...stylex.props(s.sub, under && s.under)}>{sub}</span>}
      <span {...stylex.props(s.value, (dim || worked) && s.dim)}>{children}</span>
    </>
  );
  return <li {...stylex.props(s.item)}>{onClick ? <BareButton xstyle={[s.fact, s.press]} onClick={onClick}>{inside}</BareButton> : <div {...stylex.props(s.fact, under && s.wraps)}>{inside}</div>}</li>;
}

export function Edit({ text, label, read, save, empty }: { text: string | null; label: string; read: (typed: string) => number | null; save: (value: number) => Promise<void>; empty?: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const done = useRef(false);
  const finish = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    const value = keep && typed ? read(typed) : null;
    setTyped(null);
    if (value === null || value <= 0) return;
    setSaving(typed);
    void save(value).finally(() => setSaving(null));
  };
  if (typed === null) return (
    <BareButton aria-label={`Change ${label}`} title="Click to change" xstyle={[s.edit, text === null && s.unset]} onClick={() => { done.current = false; setTyped(text ?? ""); }}>{saving ?? text ?? empty}</BareButton>
  );
  return (
    <TextField autoFocus aria-label={label} value={typed} xstyle={s.field} onChange={(e) => setTyped(e.target.value)} onFocus={(e) => e.currentTarget.select()} onBlur={() => finish(true)}
      onKeyDown={(e) => {
        const k = keyOf(e);
        if (k === "Enter") finish(true);
        else if (k === "Escape") { e.stopPropagation(); finish(false); }
      }} />
  );
}

export function Split({ parts }: { parts: { key: string; share: number; tone: "full" | "held" }[] }) {
  return (
    <div {...stylex.props(s.split)}>
      {parts.map((p) => <span key={p.key} {...stylex.props(s.part, p.tone === "full" ? s.full : s.held)} style={{ width: `${p.share * 100}%` }} />)}
    </div>
  );
}

export function Legend({ children }: { children: ReactNode }) {
  return <div {...stylex.props(s.legend)}>{children}</div>;
}

export function LegendPart({ tone, children }: { tone: "full" | "held"; children: ReactNode }) {
  return <span {...stylex.props(s.legendPart)}><span {...stylex.props(s.mark, tone === "full" ? s.full : s.held)} />{children}</span>;
}

export function LegendEnd({ children }: { children: ReactNode }) {
  return <span {...stylex.props(s.legendEnd)}>{children}</span>;
}

const s = stylex.create({
  pane: {
    boxSizing: "border-box", width: 640, maxWidth: "calc(100% - 48px)", marginBlock: 0, marginInline: "auto", paddingTop: { default: 48, [media.phone]: 24 }, paddingBottom: 120,
    fontFamily: type["--font"], fontVariantNumeric: "tabular-nums",
  },
  answer: { display: "flex", flexDirection: "column", gap: space["--space-8"] },
  title: {
    display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: space["--space-10"], margin: 0, fontFamily: type["--font-title"], fontSize: type["--font-size-2xl"], fontWeight: type["--weight-semibold"],
    lineHeight: 1.3, color: color["--text-1"],
  },
  tail: { fontFamily: type["--font"], fontSize: type["--font-size-lg"], fontWeight: type["--weight-regular"], color: color["--text-3"] },
  line: { margin: 0, fontSize: type["--font-size-lg"], fontWeight: type["--weight-regular"], lineHeight: 1.5, color: color["--text-2"] },
  section: { marginTop: 32 },
  bare: { marginTop: 24 },
  head: { display: "flex", alignItems: "center", gap: space["--space-10"], minHeight: 28, marginBottom: space["--space-4"] },
  name: { margin: 0, fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "20px", color: color["--text-1"] },
  about: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: type["--font-size-xs"], color: color["--text-3"] },
  tools: { marginLeft: "auto", display: "flex", alignItems: "center", flex: "none" },
  list: { margin: 0, padding: 0, listStyle: "none" },
  item: { marginInline: -10 },
  fact: {
    display: "flex", alignItems: "center", gap: space["--space-10"], boxSizing: "border-box", width: "100%", minHeight: 36, paddingBlock: space["--space-4"], paddingInline: space["--space-10"],
    borderRadius: radius["--radius-field"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-regular"], lineHeight: "20px", color: color["--text-1"],
  },
  press: { backgroundColor: { default: "transparent", ":hover": color["--row-hover"] } },
  icon: { flex: "none", display: "inline-grid", placeItems: "center", minWidth: 16, color: color["--text-2"] },
  what: { flexGrow: 0, flexShrink: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  sub: { flexGrow: 0, flexShrink: 100, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: type["--font-size-xs"], color: color["--text-3"] },
  value: { flex: "none", marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: space["--space-8"], textAlign: "right", whiteSpace: "nowrap" },
  under: { order: { default: 0, [media.phone]: 1 }, flexBasis: { default: "auto", [media.phone]: "100%" }, paddingLeft: { default: 0, [media.phone]: 32 }, boxSizing: "border-box" },
  wraps: { flexWrap: { default: "nowrap", [media.phone]: "wrap" }, rowGap: 0, paddingBlock: { default: space["--space-4"], [media.phone]: space["--space-8"] } },
  dim: { color: color["--text-3"] },
  edit: {
    height: 24, marginInline: -6, paddingInline: space["--space-6"], borderRadius: radius["--radius-control"],
    backgroundColor: { default: "transparent", ":hover": color["--bg-active"] }, cursor: "text",
  },
  unset: { color: color["--text-3"] },
  field: { width: 92, height: 26, marginBlock: -1, marginInline: -8, textAlign: "right", paddingInline: space["--space-8"] },
  split: { display: "flex", gap: 2, height: 6, marginTop: 24, borderRadius: radius["--radius-pill"], overflow: "hidden", backgroundColor: color["--bg-active"] },
  part: { height: "100%", transitionProperty: "width", transitionDuration: motion["--duration-move"] },
  full: { backgroundColor: color["--text-2"] },
  held: { backgroundColor: color["--text-4"] },
  legend: { display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: space["--space-16"], rowGap: space["--space-4"], marginTop: space["--space-10"], fontSize: type["--font-size-xs"], color: color["--text-3"] },
  legendPart: { display: "inline-flex", alignItems: "center", gap: space["--space-6"] },
  mark: { width: 8, height: 8, borderRadius: "50%" },
  legendEnd: { marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: space["--space-4"] },
});
