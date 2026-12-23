import * as stylex from "@stylexjs/stylex";
import { color, radius, space, type } from "../ui/tokens.stylex";

const narrow = "@container (max-width: 899px)";

export const frame = stylex.create({
  view: {
    display: "grid", gridTemplateColumns: { default: "minmax(0, 1fr) 360px", [narrow]: "minmax(0, 1fr)" }, gap: space["--space-12"], boxSizing: "border-box", minHeight: "100%",
    maxWidth: 1360, marginInline: "auto", padding: space["--space-12"], paddingBottom: { default: space["--space-12"], [narrow]: 96 }, fontFamily: type["--font"], fontVariantNumeric: "tabular-nums",
  },
  main: { display: "flex", flexDirection: "column", gap: space["--space-12"], minWidth: 0, order: { default: 0, [narrow]: 1 } },
  side: { display: { default: "flex", [narrow]: "contents" }, flexDirection: "column", gap: space["--space-12"], minWidth: 0 },
  card: {
    boxSizing: "border-box", minWidth: 0, padding: space["--space-16"], borderWidth: 1, borderStyle: "solid", borderColor: color["--border-1"], borderRadius: radius["--radius-card"],
    backgroundColor: color["--bg-card"], order: { default: 0, [narrow]: 2 },
  },
  first: { order: 0 },
  title: { margin: 0, fontFamily: type["--font-title"], fontSize: type["--font-size-xl"], fontWeight: type["--weight-semibold"], lineHeight: 1.35, color: color["--text-1"] },
  why: { marginTop: space["--space-6"], marginBottom: 0, marginInline: 0, fontSize: type["--font-size-md"], fontWeight: type["--weight-regular"], lineHeight: 1.5, color: color["--text-2"] },
  head: { marginTop: 0, marginInline: 0, marginBottom: space["--space-12"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-medium"], lineHeight: "16px", color: color["--text-3"] },
  big: { fontSize: type["--font-size-xl"], fontWeight: type["--weight-semibold"], lineHeight: 1.3, color: color["--text-1"], whiteSpace: "nowrap" },
  dim: { fontSize: type["--font-size-xs"], color: color["--text-3"], whiteSpace: "nowrap" },
  amount: { marginLeft: "auto", color: color["--text-1"], whiteSpace: "nowrap", textAlign: "right" },
  bar: { display: "block", height: 6, borderRadius: radius["--radius-pill"], backgroundColor: color["--bg-active"], overflow: "hidden" },
  barOn: { display: "block", height: "100%", borderRadius: radius["--radius-pill"] },
});
