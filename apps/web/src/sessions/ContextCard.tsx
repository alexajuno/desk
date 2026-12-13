import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useState } from "react";
import { extensions, statuses } from "../store/extensions";
import { media } from "../ui/media.stylex";
import { MenuList, MenuName, MenuRow, openMenu, toggled } from "../ui/menu";
import { color, space } from "../ui/tokens.stylex";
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
      <div className="context-head">
        <span className="context-name">Context</span>
        <span className="context-total">{tokens(c.tokens)} of {tokens(c.max)} · {c.percent}%</span>
      </div>
      <div className="context-bar">
        {parts.map((p) => <span key={p.name} className={p.name === lit ? "lit" : undefined} style={{ width: share(p.tokens) }} />)}
        {!!c.buffer && <span className="context-buffer" style={{ width: share(c.buffer) }} title={`Compacts at ${tokens(c.max - c.buffer)}`} />}
      </div>
      {parts.length > 0 && (
        <MenuList className="context-legend">
          {parts.map((p) => (
            <MenuRow key={p.name} xstyle={styles.legend} onMouseEnter={() => setLit(p.name)} onMouseLeave={() => setLit(null)}>
              <MenuName title={p.name}>{p.name}</MenuName>
              <span className="context-tokens">{tokens(p.tokens)}</span>
            </MenuRow>
          ))}
        </MenuList>
      )}
      <MenuList className="context-usage">
        {extensions.bar.map((i) => (
          <MenuRow key={i.id} xstyle={styles.usage}>
            <MenuName>{i.name}</MenuName>
            {statuses(i.text).map((t, n) => <span key={n} className="context-tokens">{t.replace(/\$\([\w-]+\)/g, "").replace(/\s+/g, " ").trim()}</span>)}
          </MenuRow>
        ))}
      </MenuList>
    </>
  );
});

const styles = stylex.create({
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
