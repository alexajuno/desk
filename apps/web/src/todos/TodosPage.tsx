import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { Fragment, useEffect, useRef, useState } from "react";
import { GLYPH } from "../ui/icons";
import { AgentMark } from "../ui/AgentMark";
import { FieldChip } from "../ui/Chip";
import { datePicker } from "../ui/datepicker";
import { media } from "../ui/media.stylex";
import { sx } from "../ui/sx";
import { Bar, BarTitle, Page, Scroll } from "../ui/Page";
import { GroupHead, TreeList } from "../ui/Row";
import { Tick } from "../ui/Tick";
import { ViewButton } from "../ui/ViewButton";
import { ListEmpty, useFolded } from "../lists/parts";
import { openSearch } from "../search/SearchBox";
import { ui } from "../store/ui";
import { TextField } from "../ui/TextField";
import { keyOf } from "../lib/keys";
import { GROUPS, groupOf, todos, type Todo } from "../store/todos";
import { color, motion, part, space, type } from "../ui/tokens.stylex";
import { momentText, whenDone } from "./words";

export function moveTo(t: Todo, text: string | null) {
  void todos.patch(t.id, { due: text && t.due?.includes("T") ? text + t.due.slice(10) : text });
}

export function pickDate(t: Todo, anchor: Element) {
  datePicker({ anchor, title: "Due date", current: t.due?.slice(0, 10) ?? null, kinds: ["day"], set: (text) => moveTo(t, text) });
}

export function todoKey(e: KeyboardEvent): boolean {
  if (location.pathname !== "/todos" || !ui.focused?.startsWith("todo:")) return false;
  const t = todos.byId(Number(ui.focused.slice(5)));
  if (!t) return false;
  const key = e.key.toLowerCase(), plain = !e.ctrlKey && !e.metaKey && !e.altKey;
  const row = document.querySelector<HTMLElement>(`[data-key="${CSS.escape(ui.focused)}"]`);
  if (plain && !e.shiftKey && key === "s") todos.tick(t);
  else if (plain && e.shiftKey && key === "d" && row) pickDate(t, row.querySelector("[data-ui=tick]") ?? row);
  else if (plain && !e.shiftKey && key === "r") todos.startRename(t.id);
  else if ((e.key === "Delete" || e.key === "Backspace") && !e.shiftKey && !e.altKey) void todos.erase(t);
  else return false;
  return true;
}

function Rename({ t }: { t: Todo }) {
  const [text, setText] = useState(t.title);
  const done = useRef(false);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    todos.startRename(null);
    const title = text.trim();
    if (save && title && title !== t.title) void todos.patch(t.id, { title });
  };
  return (
    <TextField autoFocus value={text} aria-label="Todo title" onChange={(e) => setText(e.target.value)} onBlur={() => finish(true)}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        const k = keyOf(e);
        if (k === "Enter") { e.preventDefault(); finish(true); } else if (k === "Escape") { e.stopPropagation(); finish(false); }
      }} />
  );
}

export const Moment = observer(function Moment({ t, onClick }: { t: Todo; onClick?: (anchor: Element) => void }) {
  const group = groupOf(t), late = group === "overdue";
  return (
    <FieldChip title={t.place ? "When I get home" : "Due date"} onClick={(e) => onClick?.(e.currentTarget)}>
      <span {...stylex.props(s.glyph, late && s.late)}>{t.place ? GLYPH.home : GLYPH.calendar}</span>
      <span {...stylex.props(late && s.late)}>{momentText(t.due, t.place, false, new Date(), group === "today" || group === "now")}</span>
    </FieldChip>
  );
});

const TodoRow = observer(function TodoRow({ t }: { t: Todo }) {
  const settling = todos.settling.has(t.id), done = t.done !== null, off = done || settling, key = `todo:${t.id}`;
  return (
    <li {...sx("item", s.row, settling && s.settling, ui.focused === key && s.focus)} data-key={key}
      onMouseMove={() => { if (ui.focused !== key) ui.focus(key, true); }}>
      <Tick on={off} label={done ? "Mark as not done" : "Mark as done"} onClick={() => todos.tick(t)} />
      <span {...stylex.props(s.main)}>
        {todos.renaming === t.id ? <Rename t={t} /> : <span {...stylex.props(s.title, off && s.titleOff)} onDoubleClick={() => todos.startRename(t.id)}>{t.title}</span>}
        {t.why && <span {...stylex.props(s.why)}>{t.why}</span>}
      </span>
      <span {...stylex.props(s.trail)}>
        {t.by && <AgentMark name={t.by} />}
        {done ? <span {...stylex.props(s.when)}>{whenDone(t.done!)}</span>
          : (t.due || t.place) && <Moment t={t} onClick={(anchor) => pickDate(t, anchor)} />}
      </span>
    </li>
  );
});

export const TodosPage = observer(function TodosPage() {
  const [, tick] = useState(0);
  const [doneOpen, setDoneOpen] = useState(false);
  const { shut, toggle } = useFolded("/todos", GROUPS.map((g) => g.key));
  useEffect(() => { document.title = "Todos · desk"; }, []);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  const groups = todos.groups(), done = todos.doneList();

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
                  icon={g.key === "home" ? <span {...stylex.props(s.headIcon)}>{GLYPH.home}</span> : null} label={g.label} count={g.todos.length} />
                <TreeList folded={folded}>{g.todos.map((t) => <TodoRow key={t.id} t={t} />)}</TreeList>
              </Fragment>
            );
          })}
          {!groups.length && <ListEmpty>Nothing to do.</ListEmpty>}
          {done.length > 0 && (
            <>
              <GroupHead value="done" folded={!doneOpen} toggle={() => setDoneOpen(!doneOpen)} icon={<span {...stylex.props(s.headIcon)}>{GLYPH.check}</span>} label="Done" count={done.length} />
              <TreeList folded={!doneOpen}>{done.map((t) => <TodoRow key={t.id} t={t} />)}</TreeList>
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
    flexWrap: { default: "nowrap", [media.phone]: "wrap" },
    rowGap: { default: 0, [media.phone]: space["--space-4"] },
    opacity: 1,
    transitionProperty: "opacity",
    transitionDuration: motion["--duration-move"],
  },
  settling: { opacity: 0.45 },
  focus: { backgroundColor: color["--row-hover"] },
  main: { flexGrow: 1, flexShrink: 1, flexBasis: { default: 0, [media.phone]: "calc(100% - 30px)" }, minWidth: 0, display: "flex", flexDirection: "column", gap: space["--space-2"] },
  title: {
    overflow: "hidden", textOverflow: "ellipsis",
    whiteSpace: { default: "nowrap", [media.phone]: "normal" },
    display: { default: null, [media.phone]: "-webkit-box" }, WebkitLineClamp: { default: null, [media.phone]: 2 }, WebkitBoxOrient: { default: null, [media.phone]: "vertical" },
    fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "normal", color: color["--text-1"],
  },
  titleOff: { color: color["--text-3"], textDecorationLine: "line-through" },
  why: {
    overflow: "hidden", textOverflow: "ellipsis",
    whiteSpace: { default: "nowrap", [media.phone]: "normal" },
    display: { default: null, [media.phone]: "-webkit-box" }, WebkitLineClamp: { default: null, [media.phone]: 2 }, WebkitBoxOrient: { default: null, [media.phone]: "vertical" },
    fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "normal", color: color["--text-3"],
  },
  trail: {
    display: "flex", alignItems: "center", flex: "none", gap: space["--space-12"],
    flexBasis: { default: "auto", [media.phone]: "100%" }, paddingLeft: { default: 0, [media.phone]: 30 }, boxSizing: "border-box",
  },
  headIcon: { display: "inline-flex", alignItems: "center" },
  when: {
    flex: "none", fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "normal", color: color["--text-3"],
  },
  glyph: { display: "inline-flex", color: color["--text-3"] },
  late: { color: color["--danger"] },
});
