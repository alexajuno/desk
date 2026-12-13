// An Edit or a Write as the chat draws it, the lines it changed under its file's name, as Claude Code's terminal shows
// them. It needs no git and no issue: the lines are what Claude Code kept of the call.
import * as stylex from "@stylexjs/stylex";
import { Fragment, useState } from "react";
import { StepName } from "../ui/Fold";
import { QuietButton } from "../ui/QuietButton";
import { color, space, type } from "../ui/tokens.stylex";
import { Counts, diff } from "./Changes";
import type { Item, Patch } from "./live";

// The lines an edit shows at first, and the fewest worth folding away.
const SHOWN = 16, FOLDS = 4;

export function EditDiff({ item, patch }: { item: Item; patch: Patch }) {
  const [all, setAll] = useState(false);
  const total = patch.hunks.reduce((n, h) => n + h.lines.length, 0);
  const folds = total >= SHOWN + FOLDS;
  let room = folds && !all ? SHOWN : total;
  const hunks = patch.hunks.flatMap((h) => {
    const lines = h.lines.slice(0, room);
    room -= lines.length;
    return lines.length ? [lines] : [];
  });
  return (
    <div {...stylex.props(s.edit)}>
      <div {...stylex.props(s.head)}>
        <StepName>{item.name}</StepName>
        <span {...stylex.props(s.path)}>{item.summary}</span>
        <Counts added={patch.added} deleted={patch.deleted} xstyle={s.counts} />
      </div>
      <table {...stylex.props(diff.table, s.table)}>
        <colgroup><col {...stylex.props(diff.col)} /><col /></colgroup>
        <tbody>
          {hunks.map((lines, n) => (
            <Fragment key={n}>
              {n > 0 && <tr><td {...stylex.props(diff.td, diff.no, s.no, s.skip)}>⋯</td><td {...stylex.props(diff.td, s.skip)} /></tr>}
              {lines.map(([kind, old, now, text], i) => (
                <tr key={i} {...stylex.props(kind === "+" && diff.add, kind === "-" && diff.del)}>
                  <td {...stylex.props(diff.td, diff.no, kind === "+" && diff.noAdd, kind === "-" && diff.noDel, s.no)}>{kind === "-" ? old : now}</td>
                  <td {...stylex.props(diff.td, diff.code)}>{text || " "}</td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
      {folds && (
        <QuietButton kind="line" onClick={() => setAll(!all)}>
          {all ? "Show less" : `… ${(total - SHOWN + (patch.left ?? 0)).toLocaleString()} more lines`}
        </QuietButton>
      )}
      {patch.left && (all || !folds) ? <p {...stylex.props(s.left)}>{patch.left.toLocaleString()} more lines not shown.</p> : null}
    </div>
  );
}

const s = stylex.create({
  edit: { marginBlock: space["--space-4"], marginInline: 0, paddingBlock: 0, paddingInline: space["--space-6"], fontSize: type["--font-size-xs"] },
  head: { display: "flex", alignItems: "baseline", gap: space["--space-8"], minWidth: 0, paddingBlock: space["--space-2"], paddingInline: 0 },
  path: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontFamily: type["--mono"], color: color["--text-3"] },
  counts: { flex: "none" },
  table: { fontSize: "12.5px", lineHeight: "19px" },
  no: { cursor: "auto" },
  skip: { color: color["--text-4"] },
  left: { margin: 0, color: color["--text-4"] },
});
