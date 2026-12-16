import * as stylex from "@stylexjs/stylex";
import { useRef, type KeyboardEvent } from "react";
import { enterSends } from "../lib/keys";
import { GLYPH } from "./icons";
import { RoundButton } from "./RoundButton";
import { color, motion, part, size, space, type } from "./tokens.stylex";

export function ReplyField({ value, onChange, onSend, placeholder = "Reply…" }: { value: string; onChange: (text: string) => void; onSend: () => void; placeholder?: string }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && enterSends(e) && !e.nativeEvent.isComposing) { e.preventDefault(); onSend(); }
    else if (e.key === "Escape") { e.stopPropagation(); e.currentTarget.blur(); }
  };
  return (
    <div data-ui="reply-field" onClick={() => box.current?.focus()} {...stylex.props(s.frame)}>
      <textarea ref={box} rows={1} aria-label="Reply" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={keys} {...stylex.props(s.text)} />
      <RoundButton kind="send" small title="Send  Enter" aria-label="Send" disabled={!value.trim()} icon={GLYPH.send}
        onMouseDown={(e) => e.preventDefault()} onClick={onSend} />
    </div>
  );
}

const s = stylex.create({
  frame: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    alignItems: "flex-end",
    gap: space["--space-8"],
    boxSizing: "border-box",
    minHeight: size["--control-lg"],
    paddingBlock: 3.5,
    paddingRight: 3.5,
    paddingLeft: space["--space-12"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: { default: color["--border-2"], ":focus-within": color["--border-3"] },
    borderRadius: part["--reply-radius"],
    backgroundColor: color["--bg-panel"],
    cursor: "text",
    transitionProperty: "border-color",
    transitionDuration: motion["--duration-state"],
  },
  text: {
    flex: 1,
    minWidth: 0,
    display: "block",
    boxSizing: "border-box",
    minHeight: 24,
    maxHeight: 160,
    margin: 0,
    paddingBlock: 2,
    paddingInline: 0,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    outline: "none",
    resize: "none",
    fieldSizing: "content",
    backgroundColor: "transparent",
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-regular"],
    lineHeight: "20px",
    color: color["--text-1"],
    "::placeholder": { color: color["--text-4"] },
  },
});
