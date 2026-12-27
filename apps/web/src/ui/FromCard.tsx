import * as stylex from "@stylexjs/stylex";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { QuietButton } from "luic";
import { sx } from "./sx";
import { color, radius, space, type } from "luic/tokens.stylex";

export function FromCard({ hook, icon, name, kind, action, children }: { hook?: string; icon: ReactNode; name: string; kind: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <div {...sx(hook, s.card)}>
      <div {...stylex.props(s.head)}>
        <span {...stylex.props(s.icon)}>{icon}</span>
        <span {...stylex.props(s.name)}>{name}</span>
        <span {...stylex.props(s.kind)}>{kind}</span>
        <span {...stylex.props(s.spacer)} />
        {action}
      </div>
      {children}
    </div>
  );
}

export function Folded({ html, hook, xstyle, children }: { html?: string; hook?: string; xstyle: stylex.StyleXStyles; children?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    if (!all) setLong(el.scrollHeight > el.clientHeight + 1);
  }, [html, children, all]);
  const look = sx(hook, xstyle, !all && s.fold);
  return (
    <>
      {html === undefined ? <div ref={ref} {...look}>{children}</div> : <div ref={ref} {...look} dangerouslySetInnerHTML={{ __html: html }} />}
      {long && <QuietButton kind="more" xstyle={s.more} onClick={() => setAll(!all)}>{all ? "Show less" : "Show more"}</QuietButton>}
    </>
  );
}

const s = stylex.create({
  card: {
    display: "flex",
    flexDirection: "column",
    gap: space["--space-10"],
    paddingTop: space["--space-10"],
    paddingInline: space["--space-12"],
    paddingBottom: space["--space-12"],
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-2"],
    borderRadius: radius["--radius-card"],
    backgroundColor: color["--bg-raised"],
  },
  head: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-8"],
    minWidth: 0,
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-3"],
  },
  icon: { flex: "none", display: "flex", color: color["--text-2"] },
  name: {
    flex: "none",
    maxWidth: "50%",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontFamily: type["--font"],
    fontSize: type["--font-size-sm"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-1"],
  },
  kind: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: type["--weight-regular"] },
  spacer: { flex: 1 },
  more: { alignSelf: "flex-start", marginTop: 2, marginRight: 0, marginBottom: 0, marginLeft: -8 },
  fold: { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 4, lineClamp: 4, maxHeight: "calc(4lh + 18px)", overflow: "hidden" },
});
