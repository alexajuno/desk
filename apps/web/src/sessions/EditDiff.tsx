// An Edit or a Write as the chat draws it, the lines it changed under its file's name, as Claude Code's terminal shows
// them. It needs no git and no issue: the lines are what Claude Code kept of the call.
import { Fragment, useState } from "react";
import { Counts } from "./Changes";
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
    <div className="edit">
      <div className="edit-head">
        <span className="step-name">{item.name}</span>
        <span className="edit-path">{item.summary}</span>
        <Counts added={patch.added} deleted={patch.deleted} />
      </div>
      <table className="diff">
        <colgroup><col className="diff-no-col" /><col /></colgroup>
        <tbody>
          {hunks.map((lines, n) => (
            <Fragment key={n}>
              {n > 0 && <tr className="edit-skip"><td className="diff-no">⋯</td><td /></tr>}
              {lines.map(([kind, old, now, text], i) => (
                <tr key={i} className={kind === "+" ? "diff-add" : kind === "-" ? "diff-del" : undefined}>
                  <td className="diff-no">{kind === "-" ? old : now}</td>
                  <td className="diff-code">{text || " "}</td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
      {folds && (
        <button className="cmd-more" type="button" onClick={() => setAll(!all)}>
          {all ? "Show less" : `… ${(total - SHOWN + (patch.left ?? 0)).toLocaleString()} more lines`}
        </button>
      )}
      {patch.left && (all || !folds) ? <p className="edit-left">{patch.left.toLocaleString()} more lines not shown.</p> : null}
    </div>
  );
}
