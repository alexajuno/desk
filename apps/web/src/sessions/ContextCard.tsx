import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useState } from "react";
import { extensions, statuses } from "../store/extensions";
import { media } from "../ui/media.stylex";
import { MenuList, MenuName, MenuRow, openMenu, toggled } from "../ui/menu";
import { color, space, type } from "../ui/tokens.stylex";
import type { LiveSession } from "./live";
import { tokens } from "./models";

export function openContext(anchor: HTMLElement, s: LiveSession, onClose: () => void) {
  if (toggled(anchor)) return false;
  openMenu({ anchor, className: "context-card", items: () => [], render: () => <Card s={s} />, onClose });
  return true;
}

const Card = observer(function Card({ s }: { s: LiveSession }) {
  const [lit, setLit] = useState<string | null>(null);
  const c = s.meta?.usage?.context;
  if (!c) return null;
  const parts = c.parts ?? [];
  const share = (n: number) => `${(n / c.max) * 100}%`;
  return (
    <>
      <div {...stylex.props(styles.head)}>
        <span {...stylex.props(styles.name)}>Context</span>
        <span {...stylex.props(styles.tokens)}>{tokens(c.tokens)} of {tokens(c.max)} · {c.percent}%</span>
      </div>
      <div {...stylex.props(styles.bar)}>
        {parts.map((p) => <span key={p.name} {...stylex.props(styles.part, p.name === lit && styles.lit)} style={{ width: share(p.tokens) }} />)}
        {!!c.buffer && <span {...stylex.props(styles.part, styles.buffer)} style={{ width: share(c.buffer) }} title={`Compacts at ${tokens(c.max - c.buffer)}`} />}
      </div>
      {parts.length > 0 && (
        <MenuList xstyle={styles.legendList}>
          {parts.map((p) => (
            <MenuRow key={p.name} xstyle={styles.legend} onMouseEnter={() => setLit(p.name)} onMouseLeave={() => setLit(null)}>
              <MenuName title={p.name}>{p.name}</MenuName>
              <span {...stylex.props(styles.tokens)}>{tokens(p.tokens)}</span>
            </MenuRow>
          ))}
        </MenuList>
      )}
      <MenuList xstyle={styles.usageList}>
        {extensions.bar.map((i) => (
          <MenuRow key={i.id} xstyle={styles.usage}>
            <MenuName>{i.name}</MenuName>
            {statuses(i.text).map((t, n) => <span key={n} {...stylex.props(styles.tokens)}>{t.replace(/\$\([\w-]+\)/g, "").replace(/\s+/g, " ").trim()}</span>)}
          </MenuRow>
        ))}
      </MenuList>
    </>
  );
});

const styles = stylex.create({
  head: { display: "flex", alignItems: "center", justifyContent: "space-between", height: 40, paddingBlock: 0, paddingInline: space["--space-12"] },
  name: { flex: "none", fontWeight: type["--weight-medium"], color: color["--text-1"] },
  tokens: { fontSize: type["--font-size-xs"], color: color["--text-3"], fontVariantNumeric: "tabular-nums" },
  bar: {
    display: "flex",
    gap: 1.5,
    height: 6,
    marginTop: 0,
    marginInline: space["--space-12"],
    marginBottom: space["--space-12"],
    overflow: "hidden",
    borderRadius: 3,
    backgroundColor: color["--bg-hover"],
  },
  part: { flex: "none", minWidth: 1.5, backgroundColor: color["--text-5"] },
  lit: { backgroundColor: color["--text-1"] },
  buffer: { marginLeft: "auto", backgroundColor: color["--border-2"] },
  legendList: { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", columnGap: 4 },
  usageList: {
    display: { default: "none", [media.phone]: "block" },
    marginTop: { default: 0, [media.phone]: 4 },
    borderTopWidth: { default: null, [media.phone]: "0.5px" },
    borderTopStyle: { default: null, [media.phone]: "solid" },
    borderTopColor: { default: null, [media.phone]: color["--border-pop"] },
  },
  legend: {
    gap: space["--space-6"],
    minWidth: 0,
    height: { default: 28, [media.phone]: 40 },
    color: color["--text-2"],
    backgroundColor: { default: null, ":hover": color["--bg-pop-on"] },
    cursor: "default",
  },
  usage: { cursor: { default: "pointer", [media.phone]: "default" } },
});
