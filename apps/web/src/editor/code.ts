// Inline code typed with backticks, as Linear's editor does it, both ways round. Typing the closing backtick after
// `text turns it into code, as any Markdown editor does; typing the opening one before text` that already has its
// closing backtick does too, which ProseMirror's input rules cannot, since they only read the text before the caret
// ("linear works on this but desk doesn't", the user, 17 Nov). The rules are Linear's, read from its web app's bundle
// on 17 Nov (its code mark's inputRules and its handleTextInput for "`"): the opening backtick follows the start of the
// line, a space, a tab, ( " ' [ - or /, the code neither starts with a space nor ends with whitespace, it stays on its
// line, and the caret ends after it with plain text to come.
import { markInputRule } from "@tiptap/core";
import { Code as TiptapCode } from "@tiptap/extension-code";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";

const BOUNDARY = [" ", "\t", "(", '"', "'", "[", "\uFFFC", "-", "/"];

// `code` ending at the caret, after a boundary or the line's start.
const CLOSED = /(?:^|[ \t("'[\uFFFC\-/])(`(?! )([^`\r\n\f]*[^`\s])`)$/;

export const Code = TiptapCode.extend({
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
    const code = this.type;
    return [
      new Plugin({
        key: new PluginKey("codeOpening"),
        props: {
          // The opening backtick typed before text whose closing one is already there: the text becomes code, the
          // closing backtick goes, and the opening one is never inserted.
          handleTextInput(view, from, to, text) {
            // `from`, not the selection, which lags the caret by a selectionchange when keys come in a burst.
            const { state } = view, $from = state.doc.resolve(from);
            if (text !== "`" || from !== to || $from.parent.type.spec.code || code.isInSet($from.marks())) return false;
            const before = $from.parentOffset ? $from.parent.textBetween($from.parentOffset - 1, $from.parentOffset, undefined, "\uFFFC") : "";
            if (before && !BOUNDARY.includes(before)) return false;
            const after = $from.parent.textBetween($from.parentOffset, $from.parent.content.size, "\n", "\uFFFC");
            const close = after.indexOf("`"), inner = after.slice(0, close);
            if (close <= 0 || /[\r\n\f]/.test(inner) || /\s$/.test(inner)) return false;
            const end = from + close;
            let blocked = false;
            state.doc.nodesBetween(from, end + 1, (node) => {
              if (node.isInline && (!node.isText || node.marks.some((m) => m.type.excludes(code)))) blocked = true;
            });
            if (blocked) return false;
            const tr = state.tr.delete(end, end + 1).addMark(from, end, code.create());
            view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end)).setStoredMarks([]));
            return true;
          },
        },
      }),
    ];
  },
});
