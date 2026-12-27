// The composer's box: a small editor rather than a textarea, so that `code` typed in it shows as a sent message draws
// it, in a mono box with no backticks, as Slack's composer turns it into code as a backtick closes it ("we just
// need sth like slack", the user, 11 Nov). A textarea can only draw its own text, each letter its own width, so a layer
// under it could tint the code but never drop the backticks or change its font. What the box holds is still the text
// it sends: its lines, with `code` in backticks; and the composer's completion, stash and ↑ count in that text.
import { Extension, Node, textblockTypeInputRule } from "@tiptap/core";
import { CodeBlock } from "@tiptap/extension-code-block";
import { Placeholder } from "@tiptap/extensions";
import { Slice, type Fragment, type Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, Selection, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, type Editor, type ReactNodeViewProps } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react";
import * as stylex from "@stylexjs/stylex";
import { Code, pasteInCode } from "../editor/code";
import { fence, fenced } from "../lib/fences";
import { codeBoxClass } from "../ui/CodeBlock";
import { cls } from "../ui/sx";
import { color, type } from "luic/tokens.stylex";
import { deskColor } from "../ui/tokens.stylex";
import { RefChip, refsIn } from "./refs";

const kit = StarterKit.configure({
  blockquote: false, bold: false, bulletList: false, code: false, codeBlock: false, dropcursor: false, gapcursor: false, hardBreak: false,
  heading: false, horizontalRule: false, italic: false, listItem: false, listKeymap: false, link: false, orderedList: false,
  strike: false, underline: false, trailingNode: false,
});

const Fence = CodeBlock.extend({
  addInputRules() {
    return [textblockTypeInputRule({ find: /^```$/, type: this.type })];
  },
  renderHTML: () => ["pre", { class: codeBoxClass.pre }, ["code", { class: codeBoxClass.code }, 0]],
}).configure({ exitOnTripleEnter: false });

const CODE = /`([^`\n]+)`/g;
const isFence = (n: PMNode) => Boolean(n.type.spec.code);
const fenceWidth = (n: PMNode) => 4 + String(n.attrs.language ?? "").length;
const isCode = (n: PMNode) => n.marks.some((m) => m.type.name === "code");
const isRef = (n: PMNode) => n.type.name === "ref";
const widthOf = (n: PMNode) => (isRef(n) ? String(n.attrs.text).length : isCode(n) ? (n.text?.length ?? 0) + 2 : n.text?.length ?? 0);

const Chip = ({ node }: ReactNodeViewProps) => <NodeViewWrapper as="span"><RefChip text={String(node.attrs.text)} /></NodeViewWrapper>;

const RefNode = Node.create({
  name: "ref",
  group: "inline",
  inline: true,
  atom: true,
  selectable: false,
  addAttributes: () => ({ text: { default: "" } }),
  parseHTML: () => [{ tag: "span[data-ref]", getAttrs: (el) => ({ text: (el as HTMLElement).dataset.ref }) }],
  renderHTML: ({ node }) => ["span", { "data-ref": node.attrs.text }, String(node.attrs.text)],
  renderText: ({ node }) => String(node.attrs.text),
  addNodeView: () => ReactNodeViewRenderer(Chip, { as: "span" }),
});

function plain(text: string, typing: boolean): object[] {
  const content: object[] = [];
  let from = 0;
  for (const { at, ref } of refsIn(text)) {
    if (typing && ref.kind !== "issue" && at + ref.text.length === text.length) continue;
    if (at > from) content.push({ type: "text", text: text.slice(from, at) });
    content.push({ type: "ref", attrs: { text: ref.text } });
    from = at + ref.text.length;
  }
  if (from < text.length) content.push({ type: "text", text: text.slice(from) });
  return content;
}

function paragraph(line: string, typing: boolean) {
  const content: object[] = [];
  let from = 0;
  for (const m of line.matchAll(CODE)) {
    if (m.index > from) content.push(...plain(line.slice(from, m.index), false));
    content.push({ type: "text", text: m[1], marks: [{ type: "code" }] });
    from = m.index + m[0].length;
  }
  if (from < line.length) content.push(...plain(line.slice(from), typing));
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
}

export function toDoc(text: string, typing = false) {
  return {
    type: "doc",
    content: fenced(text).flatMap((part, n, parts) => ("code" in part
      ? [{ type: "codeBlock", attrs: { language: part.label || null }, ...(part.code && { content: [{ type: "text", text: part.code }] }) }]
      : part.text.split("\n").map((line, k, lines) => paragraph(line, typing && n === parts.length - 1 && k === lines.length - 1)))),
  };
}

function lineOf(inline: PMNode | Fragment) {
  let line = "";
  inline.forEach((c) => (line += isRef(c) ? String(c.attrs.text) : isCode(c) ? `\`${c.text}\`` : c.text ?? ""));
  return line;
}

/** The text a document, or a piece of one copied, says: its lines, code in backticks. */
export function toText(content: Fragment): string {
  if (content.firstChild?.isInline) return lineOf(content);
  const lines: string[] = [];
  content.forEach((p) => lines.push(isFence(p) ? fence(p.textContent, String(p.attrs.language ?? "")) : lineOf(p)));
  return lines.join("\n");
}

// Where a place in the document falls in its text, and back. A place at a code span's edge is outside its backticks.
function offsetOf(doc: PMNode, pos: number): number {
  let off = 0;
  for (let i = 0, start = 0; i < doc.childCount; start += doc.child(i).nodeSize, i++) {
    const para = doc.child(i);
    if (i) off += 1;
    if (isFence(para)) {
      const size = para.content.size;
      if (pos <= start + 1 + size) return off + fenceWidth(para) + Math.max(pos - start - 1, 0);
      off += fenceWidth(para) + size + 4;
      continue;
    }
    let p = start + 1;
    if (pos <= p) return off;
    for (let k = 0; k < para.childCount; k++) {
      const c = para.child(k), n = c.nodeSize;
      if (isCode(c)) {
        if (pos < p + n) return off + 1 + (pos - p);
      } else if (!isRef(c) && pos <= p + n) return off + (pos - p);
      off += widthOf(c);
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
    if (isFence(para)) {
      const size = para.content.size, open = fenceWidth(para);
      if (at <= off + open + size) return p + Math.max(at - off - open, 0);
      off += open + size + 4;
      last = p + size;
      if (at <= off) return last;
      continue;
    }
    if (at <= off) return p;
    for (let k = 0; k < para.childCount; k++) {
      const c = para.child(k), n = c.nodeSize, wide = widthOf(c);
      if (at <= off + wide) return p + (isRef(c) ? 1 : isCode(c) ? Math.min(Math.max(at - off - 1, 0), n) : at - off);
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
function skillMarks(doc: PMNode, known: Set<string> | null) {
  if (!known?.size) return DecorationSet.empty;
  const found: Decoration[] = [];
  doc.forEach((para, start) => {
    if (isFence(para)) return;
    let line = "";
    const code: [number, number][] = [];
    para.forEach((c) => {
      const t = c.isText ? c.text ?? "" : "\uFFFC";
      if (isCode(c)) code.push([line.length, line.length + t.length]);
      line += t;
    });
    for (const m of line.matchAll(SLASHED)) {
      if (!known.has(m[2])) continue;
      const from = m.index + m[1].length, to = from + 1 + m[2].length;
      if (code.some(([a, b]) => from < b && a < to)) continue;
      const at = start + 1 + from;
      found.push(Decoration.inline(at, start + 1 + to, { class: cls(ci.skill) }), Decoration.inline(at, at + 1, { class: cls(ci.slash) }));
    }
  });
  return DecorationSet.create(doc, found);
}

const hearing = new PluginKey("composerHeard");
const gapAfter = (para: PMNode) => {
  const tail = para.lastChild;
  return tail && !(tail.isText && /\s$/.test(tail.text ?? "")) ? " " : "";
};
function heardWords(doc: PMNode, heard: string) {
  if (!heard) return DecorationSet.empty;
  const last = doc.lastChild!, code = isFence(last);
  return DecorationSet.create(doc, [Decoration.widget(doc.content.size - (code ? 0 : 1), () => {
    const el = document.createElement("span");
    el.className = stylex.props(styles.heard).className ?? "";
    el.textContent = `${code ? "" : gapAfter(last)}${heard}`;
    return el;
  }, { side: 1, key: heard })]);
}

const STILL = 2000;

function appendWords(editor: Editor, words: string) {
  const { doc, schema } = editor.state, last = doc.lastChild!;
  editor.view.dispatch(isFence(last)
    ? editor.state.tr.insert(doc.content.size, schema.nodes.paragraph.create(null, schema.text(words)))
    : editor.state.tr.insert(doc.content.size - 1, schema.text(gapAfter(last) + words)));
}

const Lines = Extension.create<{ known: () => Set<string> | null; heard: () => string }>({
  name: "composerLines",
  addOptions: () => ({ known: () => null, heard: () => "" }),
  addKeyboardShortcuts() {
    const newLine = () => {
      const { $head, empty } = this.editor.state.selection;
      if (!isFence($head.parent)) return this.editor.commands.splitBlock();
      if (empty && $head.parentOffset === $head.parent.content.size && $head.parent.textContent.endsWith("\n")) {
        return this.editor.chain().command(({ tr }) => (tr.delete($head.pos - 1, $head.pos), true)).exitCode().run();
      }
      return this.editor.commands.newlineInCode();
    };
    return { Enter: newLine, "Shift-Enter": newLine };
  },
  addProseMirrorPlugins() {
    const { known, heard } = this.options;
    return [new Plugin({
      key: hearing,
      props: { decorations: (state) => heardWords(state.doc, heard()) },
    }), new Plugin<DecorationSet>({
      key: skills,
      state: {
        init: (_, state) => skillMarks(state.doc, known()),
        apply: (tr, old, _, state) => (tr.docChanged || tr.getMeta(skills) ? skillMarks(state.doc, known()) : old),
      },
      props: { decorations: (state) => skills.getState(state) },
    })];
  },
});

/** What the composer asks of its box, as it asked the textarea: offsets are into the text. */
export interface ComposerBox {
  el: () => HTMLElement | null;
  caret: () => number;
  setCaret: (at: number) => void;
  put: (from: number, to: number, text: string, ref?: boolean) => void;
  opensWith: (mention: string) => void;
  focus: () => void;
  blur: () => void;
  onFirstLine: () => boolean;
  selected: () => boolean;
  text: () => string;
  append: (words: string) => void;
  flush: () => void;
}

export function ComposerInput({ value, onChange, known, heard, placeholder, onKey, onFiles, box }: {
  value: string;
  heard: string;
  onChange: (text: string, caret: number) => void;
  known: Set<string> | null;
  placeholder: string;
  onKey: (e: KeyboardEvent) => void;
  onFiles: (files: File[]) => void;
  box: Ref<ComposerBox>;
}) {
  const now = useRef({ onChange, onKey, onFiles, known, heard, placeholder });
  now.current = { onChange, onKey, onFiles, known, heard, placeholder };
  const waiting = useRef({ words: [] as string[], timer: 0 });
  const flush = () => {
    clearTimeout(waiting.current.timer);
    if (editor && !editor.isDestroyed) for (const words of waiting.current.words.splice(0)) appendWords(editor, words);
  };
  const appendAfter = (ms: number) => {
    clearTimeout(waiting.current.timer);
    waiting.current.timer = window.setTimeout(flush, ms);
  };
  const composed = useRef(appendAfter);
  composed.current = appendAfter;

  const editor = useEditor({
    extensions: [kit, Code, Fence, RefNode, Placeholder.configure({ placeholder: () => (now.current.heard ? "" : now.current.placeholder) }), Lines.configure({ known: () => now.current.known, heard: () => now.current.heard })],
    content: toDoc(value, true),
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { class: `composer-input ${cls(ci.input)}`, spellcheck: "false", role: "textbox", "aria-multiline": "true" },
      handleDOMEvents: {
        compositionupdate: () => (waiting.current.words.length && composed.current(STILL), false),
        compositionend: () => (waiting.current.words.length && composed.current(50), false),
      },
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
        if (isFence(view.state.selection.$from.parent)) return view.dispatch(view.state.tr.insertText(text.replace(/\r\n?/g, "\n")).scrollIntoView()), true;
        if (pasteInCode(view, text)) return true;
        const doc = view.state.schema.nodeFromJSON(toDoc(text.replace(/\r\n?/g, "\n")));
        const open = (n: PMNode | null) => (n && !isFence(n) ? 1 : 0);
        view.dispatch(view.state.tr.replaceSelection(new Slice(doc.content, open(doc.firstChild), open(doc.lastChild))).scrollIntoView());
        return true;
      },
      handleDrop: (_, e) => Boolean((e as DragEvent).dataTransfer?.files.length), // the composer's own drop attaches them
      clipboardTextSerializer: (slice) => {
        const only = slice.openStart && slice.content.childCount === 1 ? slice.content.firstChild : null;
        return only && isFence(only) ? only.textContent : toText(slice.content);
      },
    },
    onCreate: ({ editor: e }) => void e.view.dispatch(e.state.tr.setSelection(Selection.atEnd(e.state.doc))), // a kept draft: at its end
    onUpdate: ({ editor: e }) => now.current.onChange(toText(e.state.doc.content), offsetOf(e.state.doc, e.state.selection.head)),
  });

  // Text the composer puts in, as a stash coming back or a message that failed to go, replaces what is there. In a
  // layout effect, so that the caret the composer sets a frame later lands in the new text.
  useLayoutEffect(() => {
    if (!editor || toText(editor.state.doc.content) === value) return;
    editor.chain().setContent(toDoc(value, true), { emitUpdate: false }).command(({ tr }) => (tr.setSelection(Selection.atEnd(tr.doc)), true)).run();
  }, [editor, value]);

  // The names known, or the placeholder, changed: draw again.
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(skills, true).setMeta("addToHistory", false));
  }, [editor, known, placeholder]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const { view, state } = editor;
    view.dispatch(state.tr.setMeta("addToHistory", false));
    if (state.selection.head >= state.doc.content.size - 1) view.dom.scrollTop = view.dom.scrollHeight;
  }, [editor, heard]);

  useImperativeHandle(box, () => ({
    el: () => (editor && !editor.isDestroyed ? editor.view.dom : null),
    caret: () => (editor ? offsetOf(editor.state.doc, editor.state.selection.head) : 0),
    setCaret: (at) => void editor?.chain().focus().setTextSelection(posOf(editor.state.doc, at)).run(),
    put: (from, to, text, ref) => {
      if (!editor) return;
      const { state, view } = editor, start = posOf(state.doc, from), end = posOf(state.doc, to);
      const spaced = /^\s/.test(state.doc.resolve(end).nodeAfter?.text ?? "");
      const tr = state.tr.replaceWith(start, end, ref
        ? [state.schema.nodes.ref.create({ text }), ...(spaced ? [] : [state.schema.text(" ")])]
        : state.schema.text(text));
      if (ref && spaced) tr.setSelection(TextSelection.create(tr.doc, tr.selection.head + 1));
      view.dispatch(tr.scrollIntoView());
      view.focus();
    },
    opensWith: (mention) => {
      if (!editor || editor.isDestroyed || !editor.state.doc.firstChild?.firstChild?.text?.startsWith(`${mention} `)) return;
      editor.view.dispatch(editor.state.tr.replaceWith(1, 1 + mention.length, editor.schema.nodes.ref.create({ text: mention })));
    },
    focus: () => void editor?.commands.focus(),
    blur: () => {
      editor?.view.dom.blur();
      getSelection()?.removeAllRanges();
    },
    onFirstLine: () => {
      if (!editor) return true;
      const { $head } = editor.state.selection;
      return $head.index(0) === 0 && !(isFence($head.parent) && $head.parent.textBetween(0, $head.parentOffset).includes("\n"));
    },
    selected: () => Boolean(editor && !editor.state.selection.empty),
    text: () => (editor ? toText(editor.state.doc.content) : ""),
    append: (words) => {
      if (!editor || editor.isDestroyed) return;
      if (!editor.view.composing) return appendWords(editor, words);
      waiting.current.words.push(words);
      composed.current(STILL);
    },
    flush,
  }), [editor]);

  return <EditorContent editor={editor} />;
}

const styles = stylex.create({
  heard: {
    color: color["--text-3"],
  },
});

const ci = stylex.create({
  input: {
    minHeight: "var(--composer-room, 21px)",
    maxHeight: 240,
    overflowY: "auto",
    outlineWidth: 0,
    outlineStyle: "none",
    outlineColor: "currentcolor",
    paddingBlock: 3,
    paddingInline: 0,
    marginBlock: -3,
    marginInline: 0,
    fontFamily: type["--font"],
    fontSize: type["--font-size-md"],
    fontWeight: type["--weight-regular"],
    lineHeight: "21px",
    fontFeatureSettings: "normal",
    fontVariantLigatures: "normal",
    color: color["--text-1"],
  },
  skill: { color: deskColor["--skill-text"] },
  slash: { opacity: 0.5 },
});
