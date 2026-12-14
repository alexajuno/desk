import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useState } from "react";
import { openMenu, toggled } from "../ui/menu";
import { color, space, type } from "../ui/tokens.stylex";
import type { LiveSession } from "./live";
import { scale, tokens } from "./models";

export function openContext(anchor: HTMLElement, s: LiveSession, onClose: () => void) {
  if (toggled(anchor)) return false;
  openMenu({ anchor, className: "context-card", items: () => [], render: () => <Card s={s} />, onClose });
  return true;
}

const setupAndMessages = (parts: { name: string; tokens: number }[]) => {
  const setup = parts.filter((p) => p.name !== "Messages").reduce((n, p) => n + p.tokens, 0);
  return [{ name: "Setup", tokens: setup }, ...parts.filter((p) => p.name === "Messages")].filter((p) => p.tokens > 0);
};

const Card = observer(function Card({ s }: { s: LiveSession }) {
  const [lit, setLit] = useState<string | null>(null);
  const c = s.meta?.usage?.context;
  if (!c) return null;
  const parts = setupAndMessages(c.parts ?? []);
  const shown = parts.find((p) => p.name === lit);
  const { window, compactsAt } = scale(c);
  const at = compactsAt ? (compactsAt / window) * 100 : null;
  const share = (n: number) => `${(n / window) * 100}%`;
  return (
    <>
      <div {...stylex.props(styles.head)}>
        <span {...stylex.props(styles.name)}>Context</span>
        <span {...stylex.props(styles.tokens)}>{shown ? `${shown.name} ${tokens(shown.tokens)}` : `${tokens(c.tokens)} of ${tokens(window)}`}</span>
      </div>
      <div {...stylex.props(styles.meter, at === null && styles.meterBare)}>
        <div {...stylex.props(styles.bar)}>
          {parts.map((p) => (
            <span key={p.name} {...stylex.props(styles.part, p.name === lit && styles.lit)} style={{ width: share(p.tokens) }}
              onMouseEnter={() => setLit(p.name)} onMouseLeave={() => setLit(null)} />
          ))}
        </div>
        {at !== null && compactsAt && (
          <>
            <span {...stylex.props(styles.tick)} style={{ left: `${at}%` }} />
            <span {...stylex.props(styles.tokens, styles.compacts)} style={at > 50 ? { right: `${100 - at}%` } : { left: `${at}%` }}>
              Auto-compacts at {tokens(compactsAt)}
            </span>
          </>
        )}
      </div>
    </>
  );
});

const styles = stylex.create({
  head: { display: "flex", alignItems: "center", justifyContent: "space-between", height: 40, paddingBlock: 0, paddingInline: space["--space-12"] },
  name: { flex: "none", fontWeight: type["--weight-medium"], color: color["--text-1"] },
  tokens: { fontSize: type["--font-size-xs"], color: color["--text-3"], fontVariantNumeric: "tabular-nums" },
  meter: { position: "relative", height: 32, marginInline: space["--space-12"] },
  meterBare: { height: 18 },
  bar: {
    display: "flex",
    gap: 1.5,
    height: 6,
    overflow: "hidden",
    borderRadius: 3,
    backgroundColor: color["--bg-hover"],
  },
  tick: { position: "absolute", top: -3, width: 1.5, height: 12, marginLeft: -0.75, borderRadius: 1, backgroundColor: color["--text-3"] },
  compacts: { position: "absolute", top: 12, whiteSpace: "nowrap" },
  part: { flex: "none", minWidth: 1.5, backgroundColor: color["--text-5"] },
  lit: { backgroundColor: color["--text-1"] },
});
