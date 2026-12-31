// Inline code as Linear's editor has it, cloned from its web app's bundle (startup-root.BwelS21U.js, read 17 Nov):
// its code mark's input rule, its codeConvert and codeTripleClick plugins, and its fakeCursor plugin, which is
// curvenote's prosemirror-codemark (MIT, https://github.com/curvenote/editor) as Linear has grown it. Each edge of a
// code box is two caret places at one place in the document, inside the box and outside it, told apart by the code
// mark the caret carries; ← and → step through both, and a caret drawn by the plugin shows which one it is in. Desk's
// own attempts at those edges kept breaking ("left arrow, type a letter, then cursor is out of the box again ... can we
// just clone linear's?", the user, 17 Nov).
import { markInputRule } from "@tiptap/core";
import { Code as TiptapCode } from "@tiptap/extension-code";
import { Mark, type MarkType, type Node as PMNode, type ResolvedPos, type Slice } from "@tiptap/pm/model";
import { type EditorState, Plugin, PluginKey, Selection, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

// An opening backtick follows the start of its line or one of these.
const BOUNDARY = [" ", "\t", "(", '"', "'", "[", "￼", "-", "/"];

// `code` ending at the caret, after a boundary or the line's start.
const CLOSED = /(?:^|[ \t("'[￼\-/])(`(?! )([^`\r\n\f]*[^`\s])`)$/;

// The longest selection a backtick wraps in code.
const MAX_MATCH = 100;

// Where the caret is about a code box's edge: outside it on its left (side -1), inside it at its start (side 0),
// outside it on its right (side 0), inside it at its end (side -1), the side being the drawn caret's. `next` asks the
// next transaction to step outside, after a key the browser moves the caret for.
interface Edge { active?: boolean; side?: -1 | 0; isInside?: boolean; next?: boolean }
const cursor = new PluginKey<Edge | null>("fakeCursor");
const selecting = new PluginKey<boolean>("EditorSelecting");

const safeResolve = (doc: PMNode, pos: number) => doc.resolve(Math.min(Math.max(1, pos), doc.nodeSize - 2));
// The marks text typed here takes; at a line's start ProseMirror would lend it the next text's.
const inheritedMarksAt = ($pos: ResolvedPos) => ($pos.parentOffset === 0 ? Mark.none : $pos.marks());
const firstLength = (text: string) => new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)[Symbol.iterator]().next().value?.segment.length ?? 1;

// What code may not hold: a node in the line, such as a hard break, or a mark code cannot sit with.
function blocked(state: EditorState, from: number, to: number, code: MarkType) {
  let found = false;
  state.doc.nodesBetween(from, to, (node) => {
    if (node.isInline && (!node.isText || node.marks.some((m) => m.type.excludes(code)))) found = true;
    return !found;
  });
  return found;
}

// The caret is in code, as a typed character would be (Linear's Dy).
function inCode(state: EditorState, $pos = state.selection.$head) {
  const edge = cursor.getState(state);
  if (edge?.active && edge.isInside) return true;
  const code = state.schema.marks.code;
  return !!(code.isInSet(inheritedMarksAt(state.selection.$anchor)) || code.isInSet(inheritedMarksAt($pos)));
}

const between = (state: EditorState, from: number, to: number) =>
  state.doc.textBetween(from - 1, from) === "`" && state.doc.textBetween(to, to + 1) === "`";

// Text typed or pasted between two backticks becomes code, and the backticks go.
function fillBetween(view: EditorView, from: number, to: number, text: string) {
  const tr = view.state.tr.delete(from - 1, to + 1).insertText(text, from - 1);
  view.dispatch(tr.addMark(from - 1, from - 1 + text.length, view.state.schema.marks.code.create()));
}

// The opening backtick typed before text whose closing one is already there: the text becomes code, the closing
// backtick goes, the opening one is never inserted, and the caret ends after the code with plain text to come.
function openCode(view: EditorView, from: number, to: number) {
  // `from`, not the selection, which lags the caret by a selectionchange when keys come in a burst.
  const { state } = view, $from = state.doc.resolve(from), code = state.schema.marks.code;
  if (from !== to || inCode(state, $from)) return false;
  const before = $from.parentOffset ? $from.parent.textBetween($from.parentOffset - 1, $from.parentOffset, undefined, "￼") : "";
  if (before && !BOUNDARY.includes(before)) return false;
  const after = $from.parent.textBetween($from.parentOffset, $from.parent.content.size, "\n", "￼");
  const close = after.indexOf("`"), inner = after.slice(0, close);
  if (close <= 0 || /[\r\n\f]/.test(inner) || /\s$/.test(inner)) return false;
  const end = from + close;
  if (blocked(state, from, end + 1, code)) return false;
  const tr = state.tr.delete(end, end + 1).addMark(from, end, code.create());
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end)).setStoredMarks([]));
  return true;
}

/** Pasted text with the caret in code goes in as more of that code, if it is one line. */
export function pasteInCode(view: EditorView, text: string) {
  const { state } = view, { empty, $from, $to } = state.selection;
  const marks = state.storedMarks ?? (empty ? $from.marks() : $from.marksAcross($to));
  if (!marks || !state.schema.marks.code.isInSet(marks)) return false;
  const line = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!line || line.includes("\n")) return false;
  view.dispatch(state.tr.insertText(line).scrollIntoView());
  return true;
}

const firstText = (slice: Slice) => {
  let n = slice.content.firstChild;
  if (n && !n.isText) n = n.firstChild;
  return n;
};
const lastText = (slice: Slice) => {
  let n = slice.content.lastChild;
  while (n && !n.isText) n = n.lastChild;
  return n;
};

function handlePaste(view: EditorView, e: ClipboardEvent | null, slice: Slice) {
  const { state } = view, { from, to } = state.selection, code = state.schema.marks.code;
  // Code pasted just after a backtick takes its place.
  if (from > 0 && !inCode(state) && state.doc.textBetween(from - 1, from) === "`" && !between(state, from, from) && firstText(slice)?.marks.some((m) => m.type === code)) {
    view.dispatch(state.tr.replace(from - 1, from, slice));
    return true;
  }
  const text = e?.clipboardData?.getData("text/plain") || slice.content.textBetween(0, slice.content.size, "\n");
  if (between(state, from, to)) return fillBetween(view, from, to, text), true;
  if (!e?.clipboardData?.files.length && pasteInCode(view, text)) return true;
  // Pasted text ending in code leaves the caret outside it.
  if (!inCode(state) && lastText(slice)?.marks.some((m) => m.type === code)) {
    view.dispatch(state.tr.replaceSelection(slice).removeStoredMark(code).scrollIntoView().setMeta("paste", true).setMeta("uiEvent", "paste"));
    return true;
  }
  return false;
}

// Linear's Sy, the fake cursor's keys.
function stepOutsideNextTrAndPass(view: EditorView, action: "next" | "click" = "next") {
  view.dispatch(view.state.tr.setMeta(cursor, { action }));
  return false;
}

function stepOutside(state: EditorState, code: MarkType) {
  const { selection, doc } = state;
  if (!selection.empty) return null;
  const stored = !!code.isInSet(state.storedMarks ?? []);
  const here = !!code.isInSet(selection.$from.marks());
  const after = !!code.isInSet(safeResolve(doc, selection.from + 1).marks());
  const lineStart = selection.$from.parentOffset === 0;
  return here !== after || (!here && stored !== here) || (here && lineStart) ? state.tr.removeStoredMark(code) : null;
}

// A selection and a backtick: the selection becomes code.
function onBacktick(view: EditorView, e: KeyboardEvent, code: MarkType) {
  const { state } = view;
  if (state.selection.empty || e.metaKey || e.shiftKey || e.altKey || e.ctrlKey) return false;
  const { from, to } = state.selection;
  if (to - from >= MAX_MATCH || state.doc.rangeHasMark(from, to, code) || blocked(state, from, to, code)) return false;
  const tr = state.tr.addMark(from, to, code.create());
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, to)).removeStoredMark(code));
  return true;
}

function onArrowRightInside(view: EditorView, e: KeyboardEvent, code: MarkType) {
  if (e.metaKey) return stepOutsideNextTrAndPass(view);
  if (e.shiftKey || e.altKey || e.ctrlKey) return false;
  const { selection, doc } = view.state;
  if (!selection.empty) return false;
  const edge = cursor.getState(view.state), $from = selection.$from;
  const here = !!code.isInSet($from.marks());
  const after = !!code.isInSet($from.marksAcross(safeResolve(doc, selection.from + 1)) ?? []);
  if ($from.pos === doc.nodeSize - 3 && $from.parentOffset === $from.parent.nodeSize - 2 && edge?.active) {
    if (edge.isInside) view.dispatch(view.state.tr.removeStoredMark(code));
    return true;
  }
  if (here === after && $from.parentOffset !== 0) return false;
  if (here && (!edge?.active || edge.side === -1) && $from.parentOffset !== 0) {
    view.dispatch(view.state.tr.removeStoredMark(code));
    return true;
  }
  if (after && edge?.side === -1) {
    view.dispatch(view.state.tr.addStoredMark(code.create()));
    return true;
  }
  if (after && edge?.side === 0 && edge.isInside) {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, selection.from + firstLength($from.nodeAfter?.text ?? ""))));
    return true;
  }
  return false;
}

function onArrowRight(view: EditorView, e: KeyboardEvent, code: MarkType) {
  if (onArrowRightInside(view, e, code)) return true;
  const { selection } = view.state, $from = selection.$from;
  return selection.empty && $from.parentOffset === $from.parent.nodeSize - 2 ? stepOutsideNextTrAndPass(view) : false;
}

function onArrowLeftInside(view: EditorView, e: KeyboardEvent, code: MarkType) {
  if (e.metaKey) return stepOutsideNextTrAndPass(view);
  if (e.shiftKey || e.altKey || e.ctrlKey) return false;
  const { selection, doc } = view.state, edge = cursor.getState(view.state);
  const here = !!code.isInSet(selection.$from.marks());
  const back = !!code.isInSet(safeResolve(doc, selection.empty ? selection.from - 1 : selection.from + 1).marks());
  const lineStart = selection.$from.parentOffset === 0;
  if (here && edge?.side === -1 && lineStart) return false;
  if (edge?.side === 0 && lineStart) return view.dispatch(view.state.tr.removeStoredMark(code)), true;
  if (here && back && edge?.side === 0) return view.dispatch(view.state.tr.addStoredMark(code.create())), true;
  if ((here && !back && edge?.active && lineStart) || (!here && edge?.active && edge.side === 0)) {
    return view.dispatch(view.state.tr.removeStoredMark(code)), true;
  }
  if (here === back) return false;
  if (back || (!selection.empty && here)) {
    const tr = view.state.tr.setSelection(TextSelection.create(doc, selection.empty ? selection.from - 1 : selection.from));
    view.dispatch(!selection.empty && back ? tr.addStoredMark(code.create()) : tr.removeStoredMark(code));
    return true;
  }
  if (here && !edge?.active && selection.$from.parentOffset > 0) {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, selection.from - 1)).addStoredMark(code.create()));
    return true;
  }
  if (here && !back && edge?.active && edge.side !== -1) return view.dispatch(view.state.tr.addStoredMark(code.create())), true;
  if (here && !back && edge?.active) {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, selection.from - 1)).addStoredMark(code.create()));
    return true;
  }
  return false;
}

function onArrowLeft(view: EditorView, e: KeyboardEvent, code: MarkType) {
  if (onArrowLeftInside(view, e, code)) return true;
  const { selection } = view.state, $from = selection.$from, edge = cursor.getState(view.state);
  if ($from.pos === 1 && $from.parentOffset === 0 && edge?.side === -1) return false;
  return selection.empty && $from.parentOffset === 0 ? stepOutsideNextTrAndPass(view) : false;
}

// Linear also deletes the character itself in Firefox when the caret is drawn inside the box at its end; desk runs in
// Chrome.
function onBackspace(view: EditorView, e: KeyboardEvent, code: MarkType) {
  if (e.metaKey || e.shiftKey || e.altKey || e.ctrlKey) return false;
  const { selection, doc } = view.state, $back = safeResolve(doc, selection.from - 1);
  const back = !!code.isInSet($back.marks()), ahead = !!code.isInSet(safeResolve(doc, selection.to + 1).marks());
  return (!back || $back.parentOffset === 0) && !ahead ? stepOutsideNextTrAndPass(view) : false;
}

function onDelete(view: EditorView, e: KeyboardEvent, code: MarkType) {
  if (e.metaKey || e.shiftKey || e.altKey || e.ctrlKey) return false;
  const { selection, doc } = view.state;
  const here = !!code.isInSet(selection.$from.marks()), ahead = !!code.isInSet(safeResolve(doc, selection.to + 2).marks());
  return (!here || selection.$from.parentOffset === 0) && !ahead ? stepOutsideNextTrAndPass(view) : false;
}

// Shift Enter inside the box at its end breaks the line after the code, not inside it.
function addHardBreak(view: EditorView, code: MarkType) {
  const { selection, doc, schema } = view.state, br = schema.nodes.hardBreak;
  const here = !!code.isInSet(selection.$from.marks()), after = !!code.isInSet(safeResolve(doc, selection.from + 1).marks());
  if (!here || after || !selection.empty || !br) return false;
  const node = br.create(), tr = view.state.tr.insert(selection.to, node);
  view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(selection.to + node.nodeSize))));
  return true;
}

// Outside the box, typing must not carry the code mark the caret's place lends it.
function dropCode(state: EditorState, edge: Edge | null | undefined, code: MarkType) {
  if (edge?.active !== true || edge.isInside !== false || !state.selection.empty) return null;
  return code.isInSet(state.storedMarks ?? state.selection.$from.marks()) ? state.tr.removeStoredMark(code) : null;
}

function fakeCursor() {
  const caret = () => {
    const el = document.createElement("span");
    el.classList.add("fake-cursor");
    return el;
  };
  return new Plugin<Edge | null>({
    key: cursor,
    appendTransaction: (trs, oldState, newState) => {
      const code = newState.schema.marks.code;
      if (cursor.getState(oldState)?.next || trs[0]?.getMeta(cursor)?.action === "click") return stepOutside(newState, code);
      const edge = cursor.getState(newState);
      // Linear also carries a link the code sits in; desk's code holds no other mark.
      return edge?.active && newState.selection.empty && !edge.isInside ? dropCode(newState, edge, code) : null;
    },
    state: {
      init: () => null,
      apply(tr, _value, oldState, newState) {
        if (tr.getMeta(cursor)?.action === "next") return { next: true };
        if (selecting.getState(oldState) || tr.getMeta(selecting) === true || !tr.selection.empty) return null;
        const code = newState.schema.marks.code, $from = tr.selection.$from;
        const stored = !!code.isInSet(newState.storedMarks ?? inheritedMarksAt($from));
        const here = !!code.isInSet(newState.doc.resolve(tr.selection.from).marks());
        const after = !!code.isInSet(safeResolve(newState.doc, tr.selection.from + 1).marks());
        const lineStart = $from.parentOffset === 0;
        if (!stored && after && (!here || lineStart)) return { active: true, side: -1, isInside: false };
        if (stored && (!here || lineStart)) return { active: true, side: 0, isInside: true };
        if (!stored && here && !after) return { active: true, side: 0, isInside: false };
        if (stored && here && !after) return { active: true, side: -1, isInside: true };
        return null;
      },
    },
    props: {
      attributes: (state): Record<string, string> => (cursor.getState(state)?.active ? { class: "no-cursor" } : {}),
      decorations: (state) => {
        const { active, side } = cursor.getState(state) ?? {};
        if (!active) return DecorationSet.empty;
        return DecorationSet.create(state.doc, [Decoration.widget(state.selection.from, caret, { side, key: `code-keyboard-cursor-${side}` })]);
      },
      handleKeyDown(view, e) {
        if (!(view.state.selection instanceof TextSelection)) return false;
        syncSelection(view);
        const code = view.state.schema.marks.code;
        switch (e.key) {
          case "`": return onBacktick(view, e, code);
          case "ArrowRight": return onArrowRight(view, e, code);
          case "ArrowLeft": return onArrowLeft(view, e, code);
          case "Backspace": return onBackspace(view, e, code);
          case "Delete": return onDelete(view, e, code);
          case "ArrowUp": case "ArrowDown": case "Home": case "End": return stepOutsideNextTrAndPass(view);
          case "e": case "a": return e.ctrlKey ? stepOutsideNextTrAndPass(view) : false;
          case "Enter": return e.shiftKey ? addHardBreak(view, code) : false;
          default: return false;
        }
      },
      handleClick: (view) => stepOutsideNextTrAndPass(view, "click"),
    },
  });
}

// The browser moved the caret or the selection for the last key, and ProseMirror reads that at the selectionchange
// after it, which can come after this key when keys come fast, as a held arrow's do: read it now, or this key acts on
// the old place.
function syncSelection(view: EditorView) {
  const dom = view.dom.ownerDocument.getSelection(), { selection } = view.state;
  if (!dom?.anchorNode || !dom.focusNode || !view.dom.contains(dom.anchorNode) || !view.dom.contains(dom.focusNode)) return;
  const anchor = view.posAtDOM(dom.anchorNode, dom.anchorOffset), head = view.posAtDOM(dom.focusNode, dom.focusOffset);
  if (anchor !== selection.anchor || head !== selection.head) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head)));
}

// A mouse button held down: the caret is the mouse's, not drawn.
const mouseSelecting = () => new Plugin<boolean>({
  key: selecting,
  state: { init: () => false, apply: (tr, value) => tr.getMeta(selecting) ?? value },
  props: {
    handleDOMEvents: {
      mousedown: (view) => {
        view.dispatch(view.state.tr.setMeta(selecting, true));
        window.addEventListener("mouseup", () => void (view.isDestroyed || view.dispatch(view.state.tr.setMeta(selecting, false))), { once: true });
        return false;
      },
    },
  },
});

export const Code = TiptapCode.extend({
  // Linear's arrows step out of code at a line's end; Tiptap's would type a space there.
  exitable: false,

  addInputRules() {
    return [
      markInputRule({
        find: (text) => {
          const m = CLOSED.exec(text);
          return m && { index: m.index + m[0].length - m[1].length, text: m[1], replaceWith: m[2] };
        },
        type: this.type,
      }),
    ];
  },

  addProseMirrorPlugins() {
    return [
      fakeCursor(),
      mouseSelecting(),
      new Plugin({
        key: new PluginKey("codeConvert"),
        props: {
          handleTextInput(view, from, to, text) {
            if (text === "`") return openCode(view, from, to);
            const { state } = view;
            if (from === 0 || to === state.doc.nodeSize - 1 || state.doc.resolve(from).parent.type.spec.code || !between(state, from, to)) return false;
            return fillBetween(view, from, to, text), true;
          },
          handlePaste,
        },
      }),
      // A triple click on code selects the code.
      new Plugin({
        key: new PluginKey("codeTripleClick"),
        props: {
          handleTripleClickOn(view, pos) {
            const { state } = view, node = state.doc.nodeAt(pos);
            if (!node || !state.schema.marks.code.isInSet(node.marks)) return false;
            const $pos = state.doc.resolve(pos);
            const from = state.doc.resolve(pos - ($pos.nodeBefore?.nodeSize ?? 0)), to = state.doc.resolve(pos + ($pos.nodeAfter?.nodeSize ?? 0));
            view.dispatch(state.tr.setSelection(TextSelection.between(from, to)));
            return true;
          },
        },
      }),
    ];
  },
});
