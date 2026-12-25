import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { color, space, type } from "luic/tokens.stylex";

export function Top({ big, dim, note, end, title }: { big: string; dim?: string; note?: string; end?: ReactNode; title?: string }) {
  return (
    <div {...stylex.props(s.top)}>
      <div title={title} {...stylex.props(s.big)}>{big}{dim && <span {...stylex.props(s.dim)}>{dim}</span>}{end && <span {...stylex.props(s.end)}>{end}</span>}</div>
      {note && <div {...stylex.props(s.note)}>{note}</div>}
    </div>
  );
}

const s = stylex.create({
  top: { marginBottom: space["--space-16"], fontVariantNumeric: "tabular-nums" },
  big: { display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: space["--space-12"], fontFamily: type["--font-title"], fontSize: type["--font-size-2xl"], fontWeight: type["--weight-semibold"], lineHeight: 1.25, color: color["--text-1"] },
  dim: { fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-regular"], color: color["--text-3"] },
  end: { marginLeft: "auto", fontFamily: type["--font"], fontWeight: type["--weight-regular"] },
  note: { marginTop: space["--space-2"], fontSize: type["--font-size-sm"], color: color["--text-3"] },
});
