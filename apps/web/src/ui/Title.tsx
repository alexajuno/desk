import * as stylex from "@stylexjs/stylex";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { keyOf } from "../lib/keys";
import { ui } from "../store/ui";
import { sx } from "./sx";
import { color, part, type } from "./tokens.stylex";

// Enter during composition belongs to the input method, not to the editor.
export function useEditorKeys(isSave: (e: React.KeyboardEvent, k: string) => boolean, finish: (keep: boolean) => void) {
  const s = useRef({ composing: false, escDown: false });
  return {
    onCompositionStart: () => { s.current.composing = true; },
    onCompositionEnd: () => { s.current.composing = false; },
    onKeyDown: (e: React.KeyboardEvent) => {
      const k = keyOf(e);
      if (k === "Escape") s.current.escDown = true;
      if (e.nativeEvent.isComposing || s.current.composing) return;
      if (k === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
      else if (isSave(e, k)) { e.preventDefault(); finish(true); }
    },
    onKeyUp: (e: React.KeyboardEvent) => {
      if (keyOf(e) === "Escape" && !s.current.escDown) finish(false);
      s.current.escDown = false;
    },
  };
}

// The title, an issue's, a project's or a chat's, editable where it is, as Linear's: Enter or clicking away saves, Esc
// leaves it as it was. A chat's stays on one line in its head (line).
export function Title({ title, save, line = false, xstyle }: { title: string; save: (title: string) => unknown; line?: boolean; xstyle?: stylex.StyleXStyles }) {
  const [value, setValue] = useState(title);
  const box = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const done = useRef(true);
  useEffect(() => { if (done.current) setValue(title); }, [title]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || line) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  });
  function finish(keep: boolean) {
    if (done.current) return;
    done.current = true;
    ui.setEditing(false);
    const next = value.trim().replace(/\s+/g, " ");
    if (keep && next && next !== title) save(next);
    else setValue(title);
    box.current?.blur();
  }
  const keys = useEditorKeys((_e, k) => k === "Enter", finish);
  const props = {
    ref: box, value, "aria-label": "Title", spellCheck: false,
    onChange: (e: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => setValue(e.target.value.replace(/\n/g, " ")),
    onFocus: () => { done.current = false; ui.setEditing(true); }, onBlur: () => finish(true), ...keys,
  };
  return line
    ? <input {...props} {...sx("title", xstyle)} title="Rename" />
    : <textarea rows={1} {...props} {...stylex.props(s.title, xstyle)} />;
}

const s = stylex.create({
  title: {
    display: "block",
    boxSizing: "border-box",
    width: "100%",
    marginTop: 0,
    marginInline: 0,
    marginBottom: 16,
    padding: 0,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    outline: "none",
    backgroundColor: "transparent",
    backgroundPosition: "0px 0px",
    resize: "none",
    overflow: "hidden",
    fontFamily: type["--font-title"],
    fontSize: type["--font-size-2xl"],
    fontWeight: type["--weight-semibold"],
    lineHeight: 1.3,
    letterSpacing: part["--issue-title-spacing"],
    color: color["--text-1"],
  },
});
