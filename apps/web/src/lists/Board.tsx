// Linear's Board layout (linear.app/docs/board-layout): a column per group, each issue a card. Dragging a card to
// another column sets what the board is grouped by, as Linear's does: its status, priority, a label's value or folder. Landing
// takes no drop, since only Approve lands an issue, and says so while a card is dragged; a drop on Waiting asks on whom, as the S menu does. A card is a row
// as well: hover or J and K put it in focus for S, P and right-click, and X selects it.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useState } from "react";
import type { TreeRow } from "../lib/desk";
import { setField, setFolder } from "../issues/actions";
import { actionsMenu, fieldMenu, waitingMenu } from "../issues/menus";
import { painted } from "../issues/painted";
import { selectionMenu, selectTo } from "../issues/selection";
import { ui, type CreatorPreset } from "../store/ui";
import { PLUS, PrioIcon, StateIcon } from "../ui/icons";
import { toggled } from "../ui/menu";
import { iconOf, type Group, type ListData } from "./parts";
import { IconButton } from "../ui/IconButton";
import { Row, RowDate, RowIcon, RowTitle, Spacer } from "../ui/Row";
import { color, motion, radius, space, type } from "../ui/tokens.stylex";

type Card = TreeRow & { context?: boolean; subs?: [number, number] | null };

// Every issue of a group, each a card: the server sends a board's rows flat, but a list's nesting is undone too.
function cardsOf(items: Card[]): Card[] {
  return items.flatMap((p) => [...(p.context ? [] : [p]), ...cardsOf(p.kids as Card[])]);
}

// A folder group's name back to its path: the repos under ~/projects go by their path there.
const folderPath = (name: string) => (name === "none" ? "" : /^[~/]/.test(name) ? name : `~/projects/${name}`);

// What a drop on a column sets, or why it can't.
function dropOf(group: string, value: string): { run: (slug: string, at: { x: number; y: number }) => Promise<unknown> } | { refuse: string } {
  if (group === "status") {
    if (value === "landing") return { refuse: "Only Approve lands an issue." };
    return { run: async (slug, at) => { await setField(slug, "state", value); if (value === "waiting") waitingMenu("", at, (who) => setField(slug, "waiting_on", who)); } };
  }
  if (group === "priority") return { run: (slug) => setField(slug, "priority", value) };
  if (group.startsWith("label.")) return { run: (slug) => setField(slug, "label", `${group.slice(6)}:${value === "none" ? "" : value}`) };
  if (group === "folder") return { run: (slug) => setFolder(slug, folderPath(value)) };
  return { refuse: "Group the board to move cards between columns." };
}

const valueOf = (group: string, p: Card) =>
  group.startsWith("label.") ? p.labels?.[group.slice(6)] ?? "none" : ({ status: p.state, priority: p.priority } as Record<string, string>)[group];

export const Board = observer(function Board({ list, empty }: { list: ListData; empty: string }) {
  const group = list.view.group;
  const [dragging, setDragging] = useState<Card | null>(null);
  const [over, setOver] = useState<string | null>(null);
  if (!list.groups.length) return <p className="muted list-empty">{list.hidden ? `${list.hidden} issue${list.hidden !== 1 ? "s" : ""} hidden by filters` : empty}</p>;
  return (
    <div {...stylex.props(k.board)} onDragEnd={() => { setDragging(null); setOver(null); }}>
      {list.groups.map((g) => {
        const drop = dropOf(group, g.value), home = dragging && valueOf(group, dragging) === g.value;
        const takes = dragging && !home && "run" in drop;
        return (
          <section key={g.value} {...stylex.props(k.column, over === g.value && takes && k.over, dragging && !home && !takes && k.refuses)}
            data-group={g.value}
            onDragOver={(e) => { if (!takes) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== g.value) setOver(g.value); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
            onDrop={(e) => {
              e.preventDefault();
              const card = dragging;
              setDragging(null);
              setOver(null);
              if (!card || !("run" in drop)) return;
              void drop.run(card.slug, { x: e.clientX, y: e.clientY });
            }}>
            <ColumnHead g={g} grouped={list.grouped} />
            {dragging && !home && "refuse" in drop && <p {...stylex.props(k.refuse)}>{drop.refuse}</p>}
            <div {...stylex.props(k.cards)}>
              {cardsOf(g.items as Card[]).map((p) => <CardView key={p.slug} card={p} onDrag={setDragging} />)}
            </div>
          </section>
        );
      })}
    </div>
  );
});

function ColumnHead({ g, grouped }: { g: Group; grouped: boolean }) {
  return (
    <header {...stylex.props(k.head)}>
      {iconOf(g.icon)}<span>{grouped ? g.label : "All issues"}</span><span {...stylex.props(k.count)}>{g.count}</span>
      {g.preset && <IconButton size="sm" xstyle={k.add} type="button" label="New issue" onClick={() => ui.openCreator(g.preset as CreatorPreset)} icon={PLUS} />}
    </header>
  );
}

const CardView = observer(function CardView({ card, onDrag }: { card: Card; onDrag: (c: Card | null) => void }) {
  const p = painted(card);
  const selected = ui.selected.has(p.slug);
  const icon = (field: "priority" | "state") => (e: React.MouseEvent) => {
    e.preventDefault(); // the card is a link
    if (!toggled(e.currentTarget)) fieldMenu(p.slug, field, p[field], { anchor: e.currentTarget });
  };
  const folder = p.folder?.replace(/\/+$/, "").replace(/^~\/projects\//, "").replace(/^\/home\/[^/]+\/projects\//, "");
  return (
    <Row to={`/issue/${p.slug}`} card focus={ui.focused === p.slug} selected={selected} draggable
      data-slug={p.slug} data-state={p.state} data-priority={p.priority} data-parent={p.parent ?? ""}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/uri-list", `${location.origin}/issue/${p.slug}`);
        onDrag(card);
      }}
      onMouseMove={() => { if (ui.focused !== p.slug) ui.focus(p.slug, true); }}
      onClick={(e) => { if (!e.shiftKey) return; e.preventDefault(); selectTo(p.slug); }}
      onContextMenu={(e) => {
        e.preventDefault();
        ui.focus(p.slug);
        if (selected) selectionMenu({ x: e.clientX, y: e.clientY });
        else actionsMenu(p, { x: e.clientX, y: e.clientY }, null);
      }}>
      <span {...stylex.props(k.top)}>
        <RowIcon field="state" title="Change status  S" xstyle={k.topIcon} onClick={icon("state")}><StateIcon state={p.state} /></RowIcon>
        <RowTitle xstyle={k.title}>{p.title}</RowTitle>
      </span>
      <span {...stylex.props(k.props)}>
        <RowIcon field="priority" title="Change priority  P" onClick={icon("priority")}><PrioIcon level={p.priority} /></RowIcon>
        {p.state === "waiting" && <span {...stylex.props(k.chip)} title={`Waiting since ${p.waiting_since_short}`}>{p.waiting_on || "Waiting"} · {p.waited}</span>}
        {folder && <span {...stylex.props(k.chip)}>{folder}</span>}
        {card.subs && <span {...stylex.props(k.chip)} title="Sub-issues done">{`${card.subs[0]}/${card.subs[1]}`}</span>}
        <Spacer /><RowDate xstyle={k.date}>{p.created_short}</RowDate>
      </span>
    </Row>
  );
});

const k = stylex.create({
  board: {
    flex: 1, minHeight: 0, display: "flex", gap: space["--space-8"], overflowX: "auto",
    paddingTop: space["--space-4"], paddingInline: space["--space-4"], paddingBottom: space["--space-16"],
  },
  column: {
    flex: "none", display: "flex", flexDirection: "column", width: 320, minHeight: 0, borderRadius: radius["--radius-card"],
    transitionProperty: "background", transitionDuration: motion["--duration-quick"],
  },
  over: { backgroundColor: color["--bg-raised"], boxShadow: `inset 0 0 0 1px ${color["--border-3"]}` },
  refuses: { opacity: 0.55 },
  head: {
    flex: "none", display: "flex", alignItems: "center", gap: space["--space-8"], height: 36, paddingBlock: 0, paddingInline: space["--space-8"],
    fontSize: type["--font-size-xs"], fontWeight: type["--weight-medium"], color: color["--text-1"],
  },
  count: { color: color["--text-3"], fontWeight: type["--weight-regular"] },
  add: { marginLeft: "auto" },
  refuse: {
    marginTop: 0, marginInline: space["--space-8"], marginBottom: space["--space-8"], paddingBlock: space["--space-8"], paddingInline: space["--space-10"],
    borderWidth: 1, borderStyle: "dashed", borderColor: color["--border-3"], borderRadius: radius["--radius-field"],
    fontSize: type["--font-size-xs"], color: color["--text-3"],
  },
  cards: {
    flex: 1, minHeight: 40, display: "flex", flexDirection: "column", gap: space["--space-6"], overflowY: "auto",
    paddingTop: 2, paddingInline: space["--space-4"], paddingBottom: space["--space-8"],
  },
  top: { display: "flex", alignItems: "flex-start", gap: space["--space-8"], minWidth: 0 },
  topIcon: { marginTop: -2 },
  title: {
    whiteSpace: "normal", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", lineHeight: "18px", fontSize: type["--font-size-sm"],
  },
  props: { display: "flex", alignItems: "center", gap: space["--space-6"], minWidth: 0 },
  chip: {
    flex: "0 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", height: 20, lineHeight: "20px",
    paddingBlock: 0, paddingInline: 7, borderRadius: 48, boxShadow: `inset 0 0 0 0.5px ${color["--border-3"]}`, fontSize: 11.5, color: color["--text-2"],
  },
  date: { minWidth: 0 },
});
