import * as stylex from "@stylexjs/stylex";
import type { ReactNode, Ref } from "react";
import { color } from "./tokens.stylex";

export function FileButton({ title, inputRef, onFiles, children }: { title: string; inputRef?: Ref<HTMLInputElement>; onFiles: (files: FileList) => void; children: ReactNode }) {
  return (
    <label title={title} {...stylex.props(s.button)}>
      {children}
      <input ref={inputRef} type="file" multiple hidden onChange={(e) => { if (e.target.files) onFiles(e.target.files); e.target.value = ""; }} />
    </label>
  );
}

const s = stylex.create({
  button: {
    display: "inline-flex",
    flex: "none",
    alignItems: "center",
    justifyContent: "center",
    width: 28,
    height: 28,
    padding: 0,
    borderRadius: "50%",
    backgroundColor: { default: "transparent", ":hover": color["--bg-icon-hover"] },
    backgroundPosition: { default: "0 0", ":hover": "initial" },
    color: { default: color["--text-3"], ":hover": color["--text-1"] },
    cursor: "pointer",
  },
});
