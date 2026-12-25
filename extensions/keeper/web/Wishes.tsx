import * as stylex from "@stylexjs/stylex";
import { Button, GLYPH, GroupHead, IconButton, openMenu, toast, toggled, useStore } from "luic";
import { media } from "luic/media.stylex";
import { color, motion, radius, space, type } from "luic/tokens.stylex";
import { useState } from "react";
import { unwish, weigh, wish as wishFor, type Wish, wishes } from "./page";
import { make, saved } from "./view";
import { money } from "./words";

const SAYS = [["buy", "Buy", GLYPH.badge], ["wait", "Wait", GLYPH.clock], ["ask", "Is it worth it?", GLYPH.circle], ["no", "No", GLYPH.none]] as const;

function ask(w: Wish, at: Element) {
  if (toggled(at)) return;
  openMenu({
    anchor: at, end: true, filter: "input", width: 260, placeholder: "Worth a month, such as 200k", items: () => [], empty: `It costs ${money(w.month)} a month`,
    onEnter: (typed) => weigh(w.id, typed).then(({ worth }) => saved(`Saved what ${w.name} is worth`, () => weigh(w.id, worth)), (error: Error) => toast(error.message)),
  });
}

const remove = (w: Wish) => unwish(w.id).then(() => saved(`Removed ${w.name}`, () => wishFor({ name: w.name, price: String(w.price), lasts: w.price / w.month / 12 })), (error: Error) => toast(error.message));

export function Wishes() {
  const all = useStore(wishes), [shut, setShut] = useState<string[]>([]);
  if (!all) return null;
  if (!all.length) return <p {...stylex.props(s.none)}>No wishes<Button size="sm" onClick={() => make("wish")}>Add one</Button></p>;
  return SAYS.map(([say, label, icon]) => {
    const found = all.filter((w) => w.say === say), folded = shut.includes(say);
    if (!found.length) return null;
    return (
      <section key={say} aria-label={label}>
        <GroupHead folded={folded} toggle={() => setShut(folded ? shut.filter((x) => x !== say) : [...shut, say])} icon={<span {...stylex.props(s.icon, tones[say])}>{icon}</span>} label={label} count={found.length} add={say === "ask" ? () => make("wish") : undefined} addLabel="Add a wish" />
        {!folded && found.map((w) => (
          <div key={w.id} {...stylex.props(s.row, stylex.defaultMarker())}>
            <span {...stylex.props(s.icon, tones[say])}>{icon}</span>
            <span data-tip-cut="" {...stylex.props(s.name)}>{w.name}</span>
            <span {...stylex.props(s.why)}>{w.why}</span>
            <IconButton size="sm" label="Remove" icon={GLYPH.trash} xstyle={s.quiet} onClick={() => void remove(w)} />
            <Button size="sm" variant={say === "ask" ? "default" : "ghost"} title="What you would pay a month to have it" onClick={(e) => ask(w, e.currentTarget)}>{w.worth === null ? "Worth it?" : `${money(w.worth)} a month`}</Button>
            <span {...stylex.props(s.price)}>{money(w.price)}</span>
          </div>
        ))}
      </section>
    );
  });
}

const tones = stylex.create({ buy: { color: color["--success"] }, wait: { color: color["--warning"] }, ask: { color: color["--text-3"] }, no: { color: color["--text-4"] } });

const s = stylex.create({
  icon: { flex: "none", display: "grid" },
  row: {
    display: "flex", alignItems: "center", gap: space["--space-8"], minHeight: 44, paddingLeft: 34, paddingRight: space["--space-12"], borderRadius: radius["--radius-control"], backgroundColor: { default: "transparent", ":hover": color["--row-hover"] },
    fontSize: type["--font-size-sm"], color: color["--text-1"], transitionProperty: "background-color", transitionDuration: motion["--duration-quick"],
  },
  name: { flex: { default: "0 1 auto", [media.phone]: "1 1 0%" }, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: type["--weight-medium"] },
  why: { flex: "1 1 0%", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: color["--text-3"], display: { default: "block", [media.phone]: "none" } },
  quiet: { opacity: { default: 0, [stylex.when.ancestor(":hover")]: 1, ":focus-visible": 1, "@media (hover: none)": 1 } },
  price: { minWidth: 56, textAlign: "right", fontVariantNumeric: "tabular-nums" },
  none: { display: "flex", flexDirection: "column", alignItems: "center", gap: space["--space-12"], marginTop: 120, fontSize: type["--font-size-sm"], color: color["--text-3"] },
});
