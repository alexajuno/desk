// The composer's box: a small editor rather than a textarea, so that `code` typed in it shows as a sent message draws
// it, in a mono box with no backticks, as Slack's composer turns it into code as the closing backtick goes in ("we just
// need sth like slack", the user, 11 Nov). A textarea can only draw its own text, each letter its own width, so a layer
// under it could tint the code but never drop the backticks or change its font. What the box holds is still the text
// it sends: its lines, with `code` in backticks; and the composer's completion, stash and ↑ count in that text.
import { Extension } from "@tiptap/core";
import { Code } from "@tiptap/extension-code";
import { Placeholder } from "@tiptap/extensions";
import { Slice, type Fragment, type Node as PMNode } from "@tiptap/pm/model";
import { type EditorState, Plugin, PluginKey, Selection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react";

// Lines and inline code, and nothing else: Enter sends, Shift Enter starts a new line, and **, _ and # stay as typed.
const kit = StarterKit.configure({
  blockquote: false, bold: false, bulletList: false, code: false, codeBlock: false, dropcursor: false, gapcursor: false, hardBreak: false,
  heading: false, horizontalRule: false, italic: false, listItem: false, listKeymap: false, link: false, orderedList: false,
  strike: false, underline: false, trailingNode: false,
});

// Code ends at its closing backtick: what is typed after it is plain, as in Slack, never more code.
const code = Code.extend({ inclusive: false });

const CODE = /`([^`\n]+)`/g;
const isCode = (n: PMNode) => n.marks.some((m) => m.type.name === "code");

/** The document for a text: a paragraph a line, each `code` in it as code. */
export function toDoc(text: string) {
  return {
    type: "doc",
    content: text.split("\n").map((line) => {
      const content: object[] = [];
      let from = 0;
      for (const m of line.matchAll(CODE)) {
        if (m.index > from) content.push({ type: "text", text: line.slice(from, m.index) });
        content.push({ type: "text", text: m[1], marks: [{ type: "code" }] });
        from = m.index + m[0].length;
      }
      if (from < line.length) content.push({ type: "text", text: line.slice(from) });
      return content.length ? { type: "paragraph", content } : { type: "paragraph" };
    }),
  };
}

function lineOf(inline: PMNode | Fragment) {
  let line = "";
  inline.forEach((c) => (line += isCode(c) ? `\`${c.text}\`` : c.text ?? ""));
  return line;
}

/** The text a document, or a piece of one copied, says: its lines, code in backticks. */
export function toText(content: Fragment): string {
  if (content.firstChild?.isInline) return lineOf(content);
  const lines: string[] = [];
  content.forEach((p) => lines.push(lineOf(p)));
  return lines.join("\n");
}

// Where a place in the document falls in its text, and back. A place at a code span's edge is outside its backticks.
function offsetOf(doc: PMNode, pos: number): number {
  let off = 0;
  for (let i = 0, start = 0; i < doc.childCount; start += doc.child(i).nodeSize, i++) {
    const para = doc.child(i);
    if (i) off += 1;
    let p = start + 1;
    if (pos <= p) return off;
    for (let k = 0; k < para.childCount; k++) {
      const c = para.child(k), n = c.text?.length ?? 0;
      if (isCode(c)) {
        if (pos < p + n) return off + 1 + (pos - p);
        off += n + 2;
      } else {
        if (pos <= p + n) return off + (pos - p);
        off += n;
      }
      p += n;
      if (pos <= p) return off;
    }
    if (pos <= start + para.nodeSize) return off;
  }
  return off;
}

function posOf(doc: PMNode, at: number): number {
  let off = 0, last = 1;
  for (let i = 0, start = 0; i < doc.childCount; start += doc.child(i).nodeSize, i++) {
    const para = doc.child(i);
    if (i) off += 1;
    let p = start + 1;
    if (at <= off) return p;
    for (let k = 0; k < para.childCount; k++) {
      const c = para.child(k), n = c.text?.length ?? 0, code = isCode(c), wide = code ? n + 2 : n;
      if (at <= off + wide) return p + (code ? Math.min(Math.max(at - off - 1, 0), n) : at - off);
      off += wide;
      p += n;
    }
    last = p;
  }
  return last;
}

// A skill or command named in what is typed, as / and its name at the start or after a space, blue as claude.ai's
// composer shows one, its / at half strength; not inside code.
const SLASHED = /(^|\s)\/([\w:-]+(?:\.[\w:-]+)*)(?![\w/])/g;
const skills = new PluginKey<DecorationSet>("composerSkills");
const exit = new PluginKey("composerCodeExit");

// A caret just past code, as after its closing backtick, would sit in the code's own text in the page, and so be drawn
// inside its box, when no text follows the code on its line. A mark of no width there gives the browser a place
// outside the box to put it (ProseMirror puts a caret after a widget on its left).
function exitMark(state: EditorState) {
  const { empty, $head } = state.selection;
  if (!empty || !$head.nodeBefore || !isCode($head.nodeBefore) || ($head.nodeAfter && isCode($head.nodeAfter))) return null;
  if ((state.storedMarks ?? $head.marks()).some((m) => m.type.name === "code")) return null;
  const at = $head.pos;
  return DecorationSet.create(state.doc, [Decoration.widget(at, () => {
    const el = document.createElement("img");
    el.className = "ProseMirror-separator";
    el.alt = "";
    return el;
  }, { side: -1, marks: [], key: "exit" })]);
}

function skillMarks(doc: PMNode, known: Set<string> | null) {
  if (!known?.size) return DecorationSet.empty;
  const found: Decoration[] = [];
  doc.forEach((para, start) => {
    let line = "";
    const code: [number, number][] = [];
    para.forEach((c) => {
      const t = c.text ?? "";
      if (isCode(c)) code.push([line.length, line.length + t.length]);
      line += t;
    });
    for (const m of line.matchAll(SLASHED)) {
      if (!known.has(m[2])) continue;
      const from = m.index + m[1].length, to = from + 1 + m[2].length;
      if (code.some(([a, b]) => from < b && a < to)) continue;
      const at = start + 1 + from;
      found.push(Decoration.inline(at, start + 1 + to, { class: "skill" }), Decoration.inline(at, at + 1, { class: "skill-slash" }));
    }
  });
  return DecorationSet.create(doc, found);
}

const Lines = Extension.create<{ known: () => Set<string> | null }>({
  name: "composerLines",
  addOptions: () => ({ known: () => null }),
  // Code's end is two caret places at one place in the document, inside its box and past it, told apart by the code
  // mark the caret carries; the browser's own arrow skips one of them, so ← and → step through both, as in Slack.
  addKeyboardShortcuts() {
    const inCode = (state: EditorState) => (state.storedMarks ?? state.selection.$head.marks()).some((m) => m.type.name === "code");
    const atCodeEnd = (state: EditorState) => {
      const { empty, $head } = state.selection;
      return empty && !!$head.nodeBefore && isCode($head.nodeBefore) && !($head.nodeAfter && isCode($head.nodeAfter));
    };
    return {
      "Shift-Enter": () => this.editor.commands.splitBlock(),
      ArrowLeft: ({ editor }) => {
        const { state, view } = editor;
        if (!atCodeEnd(state) || inCode(state)) return false;
        view.dispatch(state.tr.setStoredMarks([state.schema.marks.code.create()]));
        return true;
      },
      ArrowRight: ({ editor }) => {
        const { state, view } = editor;
        if (atCodeEnd(state) && inCode(state)) return view.dispatch(state.tr.setStoredMarks([])), true;
        const { empty, $head } = state.selection;
        const after = $head.nodeAfter;
        if (!empty || !after || !isCode(after) || after.nodeSize !== 1) return false;
        const end = state.doc.resolve($head.pos + 1);
        if (end.nodeAfter && isCode(end.nodeAfter)) return false;
        const tr = state.tr.setSelection(Selection.near(end));
        view.dispatch(tr.setStoredMarks([state.schema.marks.code.create()]));
        return true;
      },
    };
  },
  addProseMirrorPlugins() {
    const known = this.options.known;
    return [new Plugin<DecorationSet>({
      key: skills,
      state: {
        init: (_, state) => skillMarks(state.doc, known()),
        apply: (tr, old, _, state) => (tr.docChanged || tr.getMeta(skills) ? skillMarks(state.doc, known()) : old),
      },
      props: { decorations: (state) => skills.getState(state) },
    }), new Plugin({ key: exit, props: { decorations: exitMark } })];
  },
});

/** What the composer asks of its box, as it asked the textarea: offsets are into the text. */
export interface ComposerBox {
  el: () => HTMLElement | null;
  caret: () => number;
  setCaret: (at: number) => void;
  focus: () => void;
  blur: () => void;
  onFirstLine: () => boolean;
  selected: () => boolean;
}

export function ComposerInput({ value, onChange, known, placeholder, onKey, onFiles, box }: {
  value: string;
  onChange: (text: string, caret: number) => void;
  known: Set<string> | null;
  placeholder: string;
  onKey: (e: KeyboardEvent) => void;
  onFiles: (files: File[]) => void;
  box: Ref<ComposerBox>;
}) {
  const now = useRef({ onChange, onKey, onFiles, known, placeholder });
  now.current = { onChange, onKey, onFiles, known, placeholder };

  const editor = useEditor({
    extensions: [kit, code, Placeholder.configure({ placeholder: () => now.current.placeholder }), Lines.configure({ known: () => now.current.known })],
    content: toDoc(value),
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { class: "composer-input", spellcheck: "false", role: "textbox", "aria-multiline": "true" },
      // The composer's keys first; whatever it leaves goes to the editor. A word an IME is still putting together, as
      // a Vietnamese one, is the IME's.
      handleKeyDown: (_, e) => {
        if (e.isComposing) return false;
        now.current.onKey(e);
        return e.defaultPrevented;
      },
      // Files attach. Text goes in as text, its `code` drawn as code, never as the page it was copied from drew it.
      handlePaste: (view, e) => {
        const files = [...(e.clipboardData?.files ?? [])];
        if (files.length) return now.current.onFiles(files), true;
        const text = e.clipboardData?.getData("text/plain");
        if (!text) return false;
        const doc = view.state.schema.nodeFromJSON(toDoc(text.replace(/\r\n?/g, "\n")));
        view.dispatch(view.state.tr.replaceSelection(new Slice(doc.content, 1, 1)).scrollIntoView());
        return true;
      },
      handleDrop: (_, e) => Boolean((e as DragEvent).dataTransfer?.files.length), // the composer's own drop attaches them
      clipboardTextSerializer: (slice) => toText(slice.content),
    },
    onCreate: ({ editor: e }) => void e.view.dispatch(e.state.tr.setSelection(Selection.atEnd(e.state.doc))), // a kept draft: at its end
    onUpdate: ({ editor: e }) => now.current.onChange(toText(e.state.doc.content), offsetOf(e.state.doc, e.state.selection.head)),
  });

  // Text the composer puts in, as a stash coming back or a message that failed to go, replaces what is there. In a
  // layout effect, so that the caret the composer sets a frame later lands in the new text.
  useLayoutEffect(() => {
    if (!editor || toText(editor.state.doc.content) === value) return;
    editor.chain().setContent(toDoc(value), { emitUpdate: false }).command(({ tr }) => (tr.setSelection(Selection.atEnd(tr.doc)), true)).run();
  }, [editor, value]);

  // The names known, or the placeholder, changed: draw again.
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(skills, true).setMeta("addToHistory", false));
  }, [editor, known, placeholder]);

  useImperativeHandle(box, () => ({
    el: () => (editor && !editor.isDestroyed ? editor.view.dom : null),
    caret: () => (editor ? offsetOf(editor.state.doc, editor.state.selection.head) : 0),
    setCaret: (at) => void editor?.chain().focus().setTextSelection(posOf(editor.state.doc, at)).run(),
    focus: () => void editor?.commands.focus(),
    blur: () => void editor?.commands.blur(),
    onFirstLine: () => !editor || editor.state.selection.$head.index(0) === 0,
    selected: () => Boolean(editor && !editor.state.selection.empty),
  }), [editor]);

  return <EditorContent editor={editor} />;
}
