import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { Button } from "./Button";
import { GLYPH } from "./icons";
import { IconButton } from "./IconButton";
import { media } from "./media.stylex";
import { ReplyField } from "./ReplyField";
import { color, radius, space, type } from "./tokens.stylex";

const rise = stylex.keyframes({ from: { opacity: 0, transform: "translateY(4px)" } });

export function Face({ by, children }: { by: "you" | "claude"; children?: ReactNode }) {
  return <span {...stylex.props(s.av, by === "claude" && s.avClaude)}>{by === "claude" ? "C" : "Y"}{children}</span>;
}

export function ThreadCard({ rises, white, xstyle, children, ...rest }: { rises?: boolean; white?: boolean; xstyle?: stylex.StyleXStyles; children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  return <div {...rest} {...stylex.props(s.card, white && s.white, rises && s.rises, stylex.defaultMarker(), xstyle)}>{children}</div>;
}

export function ResolveButton({ resolved, onClick }: { resolved: boolean; onClick: () => void }) {
  return <IconButton type="button" size="xs" round xstyle={s.resolve} label={resolved ? "Reopen" : "Resolve"} icon={GLYPH.check} onClick={onClick} />;
}

export function Comment({ by, face, divided, rises, children, ...rest }: { by: "you" | "claude"; face?: ReactNode; divided?: boolean; rises?: boolean; children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  return (
    <div {...rest} {...stylex.props(s.comment, divided && s.divided, rises && s.rises)}>
      <Face by={by}>{face}</Face>
      <div {...stylex.props(s.body)}>{children}</div>
    </div>
  );
}

export function CommentWho({ children }: { children: ReactNode }) {
  return <div {...stylex.props(s.who)}>{children}</div>;
}

export function CommentWhen({ children }: { children: ReactNode }) {
  return <span {...stylex.props(s.when)}>{children}</span>;
}

export function ThreadFoot({ value, onChange, onSend, resolved, onResolve, placeholder }: {
  value: string; onChange: (text: string) => void; onSend: () => void; resolved?: boolean; onResolve?: () => void; placeholder?: string;
}) {
  return (
    <div {...stylex.props(s.foot)}>
      <ReplyField value={value} onChange={onChange} onSend={onSend} placeholder={placeholder} />
      {onResolve && <Button type="button" size="lg" onClick={onResolve}>{resolved ? "Reopen" : "Resolve"}</Button>}
    </div>
  );
}

export const commentText = stylex.create({
  text: {
    marginTop: 2,
    fontFamily: type["--font"],
    fontSize: type["--font-size-md"],
    fontWeight: type["--weight-regular"],
    lineHeight: "22px",
    color: color["--text-1"],
  },
});

const s = stylex.create({
  rises: {
    animationName: { default: rise, [media.still]: "none" },
    animationDuration: { default: "0.18s", [media.still]: "0s" },
    animationTimingFunction: "ease",
  },
  card: {
    borderWidth: "0.5px",
    borderStyle: "solid",
    borderColor: color["--border-2"],
    borderRadius: radius["--radius-panel"],
    backgroundColor: color["--bg-raised"],
    overflow: "hidden",
  },
  white: { backgroundColor: color["--bg-card"] },
  resolve: {
    marginLeft: "auto",
    opacity: {
      default: 0,
      [stylex.when.ancestor(":hover")]: 1,
      [stylex.when.ancestor(":focus-within")]: 1,
      ":focus-visible": 1,
      "@media (hover: none)": 1,
    },
  },
  comment: { display: "flex", gap: space["--space-10"], paddingBlock: space["--space-10"], paddingInline: space["--space-12"] },
  divided: { borderTopWidth: "0.5px", borderTopStyle: "solid", borderTopColor: color["--border-1"] },
  av: {
    position: "relative",
    flex: "none",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: 20,
    height: 20,
    borderRadius: "50%",
    fontFamily: type["--font"],
    fontSize: 10,
    fontWeight: type["--weight-semibold"],
    lineHeight: "20px",
    textAlign: "center",
    backgroundColor: color["--accent"],
    color: color["--on-accent"],
  },
  avClaude: { backgroundColor: color["--bg-active"], color: color["--text-1"] },
  body: { flex: 1, minWidth: 0 },
  who: {
    display: "flex",
    alignItems: "center",
    gap: space["--space-6"],
    height: 18,
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "normal",
    color: color["--text-1"],
  },
  when: { fontWeight: type["--weight-regular"], color: color["--text-4"] },
  foot: {
    display: "flex",
    alignItems: "flex-end",
    gap: space["--space-8"],
    paddingBlock: space["--space-8"],
    paddingInline: space["--space-12"],
    borderTopWidth: "0.5px",
    borderTopStyle: "solid",
    borderTopColor: color["--border-1"],
  },
});
