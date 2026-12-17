import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { Fragment, useEffect, useState } from "react";
import { GLYPH } from "../ui/icons";
import { AgentMark } from "../ui/AgentMark";
import { FieldChip } from "../ui/Chip";
import { datePicker } from "../ui/datepicker";
import { media } from "../ui/media.stylex";
import { Bar, BarTitle, Page, Scroll } from "../ui/Page";
import { GroupHead, TreeList } from "../ui/Row";
import { Tick } from "../ui/Tick";
import { toast } from "../ui/toast";
import { ViewButton } from "../ui/ViewButton";
import { ListEmpty, useFolded } from "../lists/parts";
import { openSearch } from "../search/SearchBox";
import { GROUPS, groupOf, todos, type Todo } from "../store/todos";
import { color, motion, part, space, type } from "../ui/tokens.stylex";
import { momentText, whenDone } from "./words";

const SETTLE = 450;

export function moveTo(t: Todo, text: string | null) {
  todos.patch(t.id, { due: text && t.due?.includes("T") ? text + t.due.slice(10) : text });
}

export function pickDate(t: Todo, anchor: Element) {
  datePicker({ anchor, title: "Due date", current: t.due?.slice(0, 10) ?? null, kinds: ["day"], set: (text) => moveTo(t, text) });
}

export const Moment = observer(function Moment({ t, onClick }: { t: Todo; onClick?: (anchor: Element) => void }) {
  const late = groupOf(t) === "overdue";
  return (
    <FieldChip title={t.place ? "When I get home" : "Due date"} onClick={(e) => onClick?.(e.currentTarget)}>
      <span {...stylex.props(s.glyph, late && s.late)}>{t.place ? GLYPH.home : GLYPH.calendar}</span>
      <span {...stylex.props(late && s.late)}>{momentText(t.due, t.place)}</span>
    </FieldChip>
  );
});

const TodoRow = observer(function TodoRow({ t, settling, tick }: { t: Todo; settling: boolean; tick: (t: Todo) => void }) {
  const done = t.done !== null, off = done || settling;
  return (
    <li {...stylex.props(s.row, settling && s.settling)}>
      <Tick on={off} label={done ? "Mark as not done" : "Mark as done"} onClick={() => tick(t)} />
      <span {...stylex.props(s.main)}>
        <span {...stylex.props(s.title, off && s.titleOff)}>{t.title}</span>
        {t.why && <span {...stylex.props(s.why)}>{t.why}</span>}
      </span>
      {t.by && <AgentMark name={t.by} />}
      {done ? <span {...stylex.props(s.when)}>{whenDone(t.done!)}</span>
        : (t.due || t.place) && <Moment t={t} onClick={(anchor) => pickDate(t, anchor)} />}
    </li>
  );
});

export const TodosPage = observer(function TodosPage() {
  const [settling, setSettling] = useState<number[]>([]);
  const [doneOpen, setDoneOpen] = useState(false);
  const { shut, toggle } = useFolded("/todos", GROUPS.map((g) => g.key));
  useEffect(() => { document.title = "Todos · desk"; }, []);
  const groups = todos.groups(), done = todos.doneList();

  function tick(t: Todo) {
    if (t.done !== null) { todos.setDone(t.id, false); return; }
    if (settling.includes(t.id)) return;
    setSettling((now) => [...now, t.id]);
    setTimeout(() => {
      todos.setDone(t.id, true);
      setSettling((now) => now.filter((id) => id !== t.id));
      toast("Todo done", { label: "Undo", run: () => todos.setDone(t.id, false) });
    }, SETTLE);
  }

  return (
    <>
      <Bar crumb={<BarTitle>Todos</BarTitle>}
        tools={<ViewButton hook="new-todo" title="New todo  Q" onClick={() => openSearch(undefined, { todo: true })}>{GLYPH.plus}</ViewButton>} />
      <Scroll>
        <Page>
          {groups.map((g) => {
            const folded = shut.includes(g.key);
            return (
              <Fragment key={g.key}>
                <GroupHead value={g.key} folded={folded} toggle={(all, el) => toggle(g.key, all, el)}
                  icon={<span {...stylex.props(g.key === "overdue" && s.late)}>{g.key === "home" ? GLYPH.home : GLYPH.calendar}</span>} label={g.label} count={g.todos.length} />
                <TreeList folded={folded}>{g.todos.map((t) => <TodoRow key={t.id} t={t} settling={settling.includes(t.id)} tick={tick} />)}</TreeList>
              </Fragment>
            );
          })}
          {!groups.length && <ListEmpty>Nothing to do.</ListEmpty>}
          {done.length > 0 && (
            <>
              <GroupHead value="done" folded={!doneOpen} toggle={() => setDoneOpen(!doneOpen)} icon={GLYPH.check} label="Done" count={done.length} />
              <TreeList folded={!doneOpen}>{done.map((t) => <TodoRow key={t.id} t={t} settling={false} tick={tick} />)}</TreeList>
            </>
          )}
        </Page>
      </Scroll>
    </>
  );
});

const s = stylex.create({
  row: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-12"],
    boxSizing: "border-box",
    minHeight: part["--row-height"],
    paddingBlock: space["--space-6"],
    paddingRight: space["--space-16"],
    paddingLeft: space["--space-24"],
    borderRadius: part["--row-radius"],
    backgroundColor: { default: null, ":hover": color["--row-hover"] },
    opacity: 1,
    transitionProperty: "opacity",
    transitionDuration: motion["--duration-move"],
  },
  settling: { opacity: 0.45 },
  main: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: space["--space-2"] },
  title: {
    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
    fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "normal", color: color["--text-1"],
  },
  titleOff: { color: color["--text-3"], textDecorationLine: "line-through" },
  why: {
    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
    fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "normal", color: color["--text-3"],
  },
  when: {
    flex: "none", fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "normal", color: color["--text-3"],
    display: { default: null, [media.phone]: "none" },
  },
  glyph: { display: "inline-flex", color: color["--text-3"] },
  late: { color: color["--danger"] },
});
