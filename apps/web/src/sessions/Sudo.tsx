import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { typing } from "../lib/keys";
import { ON_LAPTOP } from "../lib/markdown";
import { media } from "../ui/media.stylex";
import { GLYPH } from "../ui/icons";
import { MenuFootButton } from "../ui/menu";
import { IconButton, TextField } from "luic";
import { color, motion, part, shadow, size, space, type } from "../ui/tokens.stylex";
import { elapsed, useTick } from "./Dock";
import type { Ask, LiveSession } from "./live";

interface Ran { since: number; out: string; exit: number | null }
interface Sudo { command: string; why: string; folder: string; who: string; user: string; looking: boolean; checking: boolean; said: string; ran: Ran | null }

export const SudoBlock = observer(function SudoBlock({ s, ask }: { s: LiveSession; ask: Ask }) {
  const { command, why, folder, who, ran } = ask.input as unknown as Sudo;
  const note = [who, why].filter(Boolean).join(": ");
  const [folds, setFolds] = useState(localStorage.sudoFolded === "1");
  const folded = folds && ran !== null;
  const fold = () => {
    if (folds) delete localStorage.sudoFolded;
    else localStorage.sudoFolded = "1";
    setFolds(!folds);
  };
  return (
    <section aria-label="A command to run with sudo" {...stylex.props(t.block)}
      onClick={(e) => { if (getSelection()?.isCollapsed) e.currentTarget.querySelector("input")?.focus({ preventScroll: true }); }}>
      {!folded && (
        <Pager follow={ran !== null}>
          {note && <div># {note}</div>}
          <div {...stylex.props(t.command)}><span {...stylex.props(t.dim)}>{folder} $ </span>sudo {command}</div>
          {ran?.out && <div>{ran.out}</div>}
        </Pager>
      )}
      {ran ? (
        <div {...stylex.props(t.foot)}>
          {folded && <span {...stylex.props(t.command, t.cut)}><span {...stylex.props(t.dim)}>$ </span>sudo {command}</span>}
          <Status {...ran} />
          <IconButton size="sm" type="button" label={folded ? "Expand" : "Collapse"} aria-expanded={!folded} icon={folded ? GLYPH.up : GLYPH.down}
            xstyle={t.fold} onMouseDown={(e) => e.preventDefault()} onClick={fold} />
        </div>
      ) : <Password s={s} ask={ask} />}
    </section>
  );
});

function Status({ since, exit }: Ran) {
  useTick(exit === null);
  return <div {...stylex.props(t.status, exit ? t.failed : t.dim)}>{exit === null ? `running ${elapsed(since)}` : `Exit code ${exit}`}</div>;
}

function Pager({ follow, children }: { follow: boolean; children: ReactNode }) {
  const [below, setBelow] = useState<boolean | null>(null);
  const view = useRef<HTMLDivElement>(null), atEnd = useRef(true);
  const look = useCallback(() => {
    const el = view.current!, more = el.scrollHeight - el.scrollTop - el.clientHeight > 2;
    atEnd.current = !more;
    setBelow(el.scrollHeight > el.clientHeight ? more : null);
  }, []);
  useLayoutEffect(() => { atEnd.current = true; }, [follow]);
  useLayoutEffect(() => {
    if (follow && atEnd.current) view.current!.scrollTop = view.current!.scrollHeight;
    look();
  });
  useEffect(() => {
    const resized = new ResizeObserver(look);
    resized.observe(view.current!);
    return () => resized.disconnect();
  }, [look]);
  return (
    <>
      <div ref={view} onScroll={look} {...stylex.props(t.pager, follow && t.short)}>{children}</div>
      {!follow && below !== null && <div aria-hidden {...stylex.props(t.dim, !below && t.unseen)}>--More--</div>}
    </>
  );
}

function catchTyping(then?: HTMLElement | null) {
  const sink = document.createElement("input");
  sink.type = "password";
  sink.autocomplete = "one-time-code";
  Object.assign(sink.style, { position: "fixed", opacity: "0", pointerEvents: "none" });
  let quiet = 0;
  const wait = () => {
    clearTimeout(quiet);
    quiet = window.setTimeout(() => {
      const held = document.activeElement === sink;
      sink.remove();
      if (held) then?.focus({ preventScroll: true });
    }, 2000);
  };
  sink.addEventListener("input", wait);
  document.body.append(sink);
  sink.focus({ preventScroll: true });
  wait();
}

const Password = observer(function Password({ s, ask }: { s: LiveSession; ask: Ask }) {
  const { user, looking, checking, said } = ask.input as unknown as Sudo;
  const line = useRef<HTMLFormElement>(null), field = useRef<HTMLInputElement>(null), answered = useRef(false);
  const [failed, setFailed] = useState("");
  const wrong = failed || said;
  useLayoutEffect(() => {
    const input = field.current;
    if (!input) return;
    const box = line.current!.closest(".dock-foot")?.querySelector<HTMLElement>(".composer-input");
    const at = typing(document.activeElement);
    if (at ? at === box && !box.textContent : input.closest(".dock, .harness")) input.focus({ preventScroll: true });
    return () => {
      if (document.activeElement !== input) return;
      if (answered.current) box?.focus({ preventScroll: true });
      else catchTyping(box);
    };
  }, []);
  const answer = async (password?: string) => {
    if (checking && password !== undefined) return;
    answered.current = true;
    setFailed("");
    setFailed(await s.sudo(ask.id, password));
  };
  const send = (e?: FormEvent) => {
    e?.preventDefault();
    const input = field.current, password = input?.value;
    if (!input || password === undefined || checking) return input?.focus();
    input.value = "";
    void answer(password);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || e.code !== "KeyC" || !getSelection()?.isCollapsed) return;
    e.preventDefault();
    void answer();
  };
  return (
    <form ref={line} onSubmit={send} {...stylex.props(t.form)}>
      {wrong && <div role="alert" {...stylex.props(t.wrong)}>{wrong}</div>}
      <div {...stylex.props(t.line)}>
        {ON_LAPTOP ? (
          <>
            <span>[sudo] password for {user}:</span>
            <TextField ref={field} password terminal readOnly={checking} placeholder={looking ? "looking for your face" : checking ? "checking" : "▯"} aria-label={`Password for ${user}`}
              xstyle={t.typed} onKeyDown={onKeyDown} onInput={() => { answered.current = false; }} />
          </>
        ) : <span {...stylex.props(t.typed)}>{looking ? "Looking for your face. Or type the password in desk on the laptop." : "Type the password in desk on the laptop."}</span>}
        <span onMouseDown={(e) => e.preventDefault()} {...stylex.props(t.keys)}>
          <MenuFootButton keys={ON_LAPTOP ? "Ctrl C" : ""} onClick={() => void answer()}>Refuse</MenuFootButton>
          {ON_LAPTOP && <span {...stylex.props(checking && t.unseen)}><MenuFootButton onClick={() => send()}>Run</MenuFootButton></span>}
        </span>
      </div>
    </form>
  );
});

const rise = stylex.keyframes({ from: { opacity: 0, transform: "translateY(4px)" }, to: { opacity: 1, transform: "none" } });

const t = stylex.create({
  block: {
    flex: "none",
    display: "flex",
    flexDirection: "column",
    boxSizing: "border-box",
    width: { default: `min(${size["--column"]}, calc(100% - 48px))`, [media.phone]: "calc(100% - 16px)" },
    maxHeight: "45vh",
    marginInline: "auto",
    marginBottom: space["--space-8"],
    paddingTop: space["--space-10"],
    paddingRight: space["--space-8"],
    paddingBottom: space["--space-8"],
    paddingLeft: space["--space-12"],
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: color["--composer-border"], ":focus-within": color["--composer-focus"] },
    borderRadius: part["--composer-radius"],
    backgroundColor: color["--composer-bg"],
    boxShadow: { default: null, ":focus-within": shadow["--composer-ring"] },
    fontFamily: type["--mono"],
    fontSize: "12.5px",
    fontWeight: "normal",
    lineHeight: "19px",
    color: color["--text-3"],
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    cursor: "text",
    transitionProperty: "border-color",
    transitionDuration: motion["--duration-state"],
    animationName: { default: rise, [media.still]: "none" },
    animationDuration: { default: "0.18s", [media.still]: "0s" },
    animationTimingFunction: "ease",
  },
  pager: { minHeight: 0, overflowX: "hidden", overflowY: "auto" },
  short: { maxHeight: 228 },
  command: { color: color["--text-1"], wordBreak: "break-all" },
  dim: { color: color["--text-4"] },
  unseen: { visibility: "hidden" },
  wrong: { color: color["--danger"] },
  failed: { color: color["--state-waiting"] },
  status: { flex: "none" },
  foot: { flex: "none", display: "flex", alignItems: "center", columnGap: "1ch" },
  cut: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  fold: { marginLeft: "auto", marginBlock: -2 },
  form: { margin: 0 },
  line: { display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: "1ch" },
  typed: { flexGrow: 1, flexShrink: 1, flexBasis: 96, minWidth: 0 },
  keys: { flex: "none", display: "flex", marginLeft: "auto", fontFamily: type["--font"] },
});
