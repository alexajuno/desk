import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { Row, RowTitle, type RowProps } from "./Row";
import { join } from "./sx";
import { color, radius, space, type } from "./tokens.stylex";

export function Notice({ read, hook, xstyle, ...rest }: RowProps & { read?: boolean }) {
  return <Row {...rest} hook={join("inbox-row", read && "read", hook)} xstyle={[n.row, xstyle]} />;
}

export function NoticeMark({ kind, label, children }: { kind?: "status" | "agent"; label?: string; children: ReactNode }) {
  return <span {...stylex.props(n.mark, kind === "status" && n.status, kind === "agent" && n.agent)} aria-label={label}>{children}</span>;
}

export function NoticeLines({ read, title, from, says, age, ageTitle }: {
  read?: boolean; title: string; from?: ReactNode; says: ReactNode; age: ReactNode; ageTitle?: string;
}) {
  return (
    <span {...stylex.props(n.lines)}>
      <span {...stylex.props(n.line)}><span {...stylex.props(n.dot, read && n.gone)} aria-label="Unread" /><RowTitle xstyle={[n.title, read && n.titleRead]}>{title}</RowTitle></span>
      <span {...stylex.props(n.line, n.sub)}>
        {from && <span {...stylex.props(n.from)}>{from}</span>}
        <span {...stylex.props(n.says)}>{says}</span><span {...stylex.props(n.age)} title={ageTitle}>{age}</span>
      </span>
    </span>
  );
}

const n = stylex.create({
  row: {
    height: "auto", gap: space["--space-12"], marginBlock: 0, marginInline: space["--space-10"],
    paddingTop: 0, paddingRight: space["--space-8"], paddingBottom: 0, paddingLeft: space["--space-8"], borderRadius: radius["--radius-field"],
  },
  mark: {
    position: "relative", flex: "none", display: "grid", placeItems: "center", width: 32, height: 32, borderRadius: "50%",
    backgroundColor: color["--avatar-session"], color: color["--on-fill"],
  },
  agent: { fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "normal" },
  status: { backgroundColor: "transparent", backgroundPosition: "0px 0px" },
  lines: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2, paddingBlock: space["--space-10"], paddingInline: 0 },
  line: { display: "flex", alignItems: "center", gap: space["--space-4"], minWidth: 0, height: 17 },
  sub: {
    height: 15, fontFamily: type["--font"], fontSize: type["--font-size-xs"], fontWeight: type["--weight-regular"], lineHeight: "normal", color: color["--text-3"],
  },
  dot: { flex: "none", width: 8, height: 8, marginRight: 2, borderRadius: "50%", backgroundColor: color["--accent"] },
  gone: { display: "none" },
  title: {
    flex: 1, minWidth: 0, fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "normal",
    color: color["--text-2"],
  },
  titleRead: { color: color["--text-3"] },
  from: { flex: "none", fontSize: type["--font-size-xs"] },
  says: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  age: { flex: "none", marginLeft: space["--space-4"] },
});
