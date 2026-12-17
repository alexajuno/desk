import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { AgentMark } from "../ui/AgentMark";
import { Button } from "../ui/Button";
import { GLYPH } from "../ui/icons";
import { toast } from "../ui/toast";
import { todos, type Todo } from "../store/todos";
import { dayText } from "../lib/periods";
import { color, space, type } from "../ui/tokens.stylex";
import { Moment, pickDate } from "./TodosPage";
import { momentText, whenDone } from "./words";

function moveWithUndo(t: Todo, fields: { due?: string | null; place?: string | null }, said: string) {
  const was = { due: t.due, place: t.place };
  todos.patch(t.id, fields);
  toast(said, { label: "Undo", run: () => todos.patch(t.id, was.place ? { place: was.place } : { due: was.due }) });
}

export const TodoPane = observer(function TodoPane({ id }: { id: number }) {
  const t = todos.byId(id);
  if (!t) return <div {...stylex.props(s.gone)}>This todo is gone.</div>;
  const now = new Date(), tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const closed = t.done !== null;
  return (
    <div {...stylex.props(s.pane)}>
      <div {...stylex.props(s.column)}>
        <h1 {...stylex.props(s.title)}>{t.title}</h1>
        {t.why && <p {...stylex.props(s.why)}>{t.why}</p>}
        <div {...stylex.props(s.facts)}>
          {closed ? <span {...stylex.props(s.done)}>{GLYPH.check}Done {whenDone(t.done!).toLowerCase()}</span>
            : <Moment t={t} onClick={(anchor) => pickDate(t, anchor)} />}
          {t.by && <AgentMark name={t.by} />}
        </div>
        <div {...stylex.props(s.actions)}>
          {closed ? (
            <Button type="button" onClick={() => todos.setDone(t.id, false)}>Reopen</Button>
          ) : (
            <>
              <Button type="button" variant="primary" icon={GLYPH.check}
                onClick={() => { todos.setDone(t.id, true); toast("Todo done", { label: "Undo", run: () => todos.setDone(t.id, false) }); }}>Done</Button>
              {now.getHours() < 20 && (
                <Button type="button" onClick={() => moveWithUndo(t, { due: `${dayText(now)}T20:00` }, "Moved to tonight")}>Tonight</Button>
              )}
              <Button type="button" onClick={() => moveWithUndo(t, { due: `${dayText(tomorrow)}T${t.due?.includes("T") ? t.due.slice(11) : "09:00"}` }, `Moved to ${momentText(dayText(tomorrow), null).toLowerCase()}`)}>Tomorrow</Button>
              <Button type="button" onClick={() => moveWithUndo(t, { place: "home" }, "Moved to when you get home")}>When I get home</Button>
              <Button type="button" onClick={(e) => pickDate(t, e.currentTarget)}>Pick a date</Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
});

const s = stylex.create({
  pane: { display: "flex", justifyContent: "center", boxSizing: "border-box", minHeight: "100%", paddingBlock: space["--space-24"], paddingInline: space["--space-24"] },
  column: { display: "flex", flexDirection: "column", gap: space["--space-16"], width: "100%", maxWidth: 560, paddingTop: space["--space-24"] },
  title: {
    margin: 0, fontFamily: type["--font-title"], fontSize: type["--font-size-2xl"], fontWeight: type["--weight-semibold"], lineHeight: 1.25, color: color["--text-1"],
  },
  why: { margin: 0, fontFamily: type["--font"], fontSize: type["--font-size-lg"], fontWeight: type["--weight-regular"], lineHeight: 1.5, color: color["--text-2"] },
  facts: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space["--space-12"] },
  done: {
    display: "inline-flex", alignItems: "center", gap: space["--space-6"],
    fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-medium"], lineHeight: "normal", color: color["--text-3"],
  },
  actions: { display: "flex", flexWrap: "wrap", gap: space["--space-8"], paddingTop: space["--space-8"] },
  gone: { display: "grid", placeItems: "center", height: "100%", fontFamily: type["--font"], fontSize: type["--font-size-sm"], color: color["--text-3"] },
});
