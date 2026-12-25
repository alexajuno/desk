import * as stylex from "@stylexjs/stylex";
import { useState } from "react";
import { BareButton, createStore, toast, useStore } from "luic";
import { color, space, type } from "luic/tokens.stylex";
import { openAside } from "@desk/frame/Aside";
import type { About, Guide } from "@desk/sessions/guides";
import { filters } from "./filter";
import { ask, asking, cash, load, page, place, report, send } from "./page";

const HEAD = /^(?:\[(?:Looking at|About) [^\n]*\]\n)+\n?/, ABOUT = /^\[About (\S+): ([^\n]*)\]$/gm;
const SAVED = /^Saved #(\d+): (.*) Take it back with undo \1\.$/gm;
const CHANGED = [/^(\S+: .+ is now .+?)\. Every answer uses it from now on\.$/gm, /^(Wish \d+ is (?:on the list|changed|off the list): .+)\.$/gm];

const plain = (text: string) => text.split(/\s+/).join(" ").trim().replaceAll("[", "(").replaceAll("]", ")");

export const about = createStore<About[]>([]);

export function tellAbout(one: About) {
  if (!about.get().some((a) => a.id === one.id)) about.set([...about.get(), one]);
  openAside();
}

function where() {
  const { view } = place.get(), { values, not } = filters.money.get(), only = values.length ? `, ${not ? "all but" : "only"} ${values.join(" and ")}` : "";
  const dated = view === "time" ? page.get() : view === "analytics" ? report.get() : null, name = view[0].toUpperCase() + view.slice(1);
  if (dated) return `${name}, ${dated.from === dated.to ? dated.from : `${dated.from} to ${dated.to}`}`;
  if (view === "money") return `${name}, ${cash.get()?.month ?? ""}${only}`;
  if (view !== "payments") return name;
  const { month, words } = asking.get();
  return `${name}${month ? `, ${month}` : ""}${only}${words.trim() ? `, searched for "${words.trim()}"` : ""}`;
}

const gone = createStore<ReadonlySet<number>>(new Set());

async function stands() {
  const { ids } = await ask<{ ids: number[] }>("told/gone").catch(() => ({ ids: [] as number[] }));
  gone.set(new Set(ids));
}

function Change({ id, text }: { id: number | null; text: string }) {
  const off = useStore(gone).has(id ?? -1), [busy, setBusy] = useState(false);
  const turn = async () => {
    setBusy(true);
    try {
      await send(`told/${off ? "redo" : "undo"}`, { id });
      await Promise.all([stands(), load()]);
    } catch (error) {
      toast((error as Error).message);
    }
    setBusy(false);
  };
  return (
    <div {...stylex.props(s.change)}>
      <span title={text} {...stylex.props(s.text, off && s.off)}>{text}</span>
      {id !== null && <BareButton disabled={busy} onClick={() => void turn()} xstyle={s.undo}>{off ? "Redo" : "Undo"}</BareButton>}
    </div>
  );
}

export const keeperGuide: Guide = {
  agent: "keeper",
  about,
  word: (text, chips) => (text.startsWith("/") ? text : [`[Looking at ${plain(where())}]`, ...chips.map((a) => `[About ${plain(a.id)}: ${plain(a.label)}]`), "", text].join("\n")),
  read(text) {
    const head = HEAD.exec(text)?.[0] ?? "";
    return { text: text.slice(head.length), about: [...head.matchAll(ABOUT)].map(([, id, label]) => ({ id, label })) };
  },
  outcome(tool, said) {
    if (tool !== "Bash") return null;
    const rows = [
      ...[...said.matchAll(SAVED)].map((m) => ({ at: m.index, id: Number(m[1]) as number | null, text: m[2].replace(/\.$/, "") })),
      ...CHANGED.flatMap((told) => [...said.matchAll(told)].map((m) => ({ at: m.index, id: null, text: m[1] }))),
    ].sort((a, b) => a.at - b.at);
    return rows.length ? rows.map((r) => <Change key={r.at} id={r.id} text={r.text} />) : null;
  },
  settled: () => void Promise.all([stands(), load()]),
};

const s = stylex.create({
  change: { display: "flex", alignItems: "center", gap: space["--space-8"], minHeight: 28, fontSize: type["--font-size-sm"], color: color["--text-2"] },
  text: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  off: { textDecorationLine: "line-through", color: color["--text-4"] },
  undo: { flex: "none", color: { default: color["--text-3"], ":hover": color["--text-1"] } },
});
