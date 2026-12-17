import * as stylex from "@stylexjs/stylex";
import { Button } from "./Button";
import { closeMenu, openMenu } from "./menu";
import { color, space, type } from "./tokens.stylex";

type Asked = { anchor: Element | null; text: string; label: string; run: () => unknown };

export function confirm({ anchor, text, label, run }: Asked) {
  openMenu({ anchor, end: true, className: "confirm", items: () => [], render: () => <Confirm text={text} label={label} run={run} /> });
}

function Confirm({ text, label, run }: Omit<Asked, "anchor">) {
  return (
    <div {...stylex.props(s.box)}>
      <p {...stylex.props(s.text)}>{text}</p>
      <div {...stylex.props(s.foot)}>
        <Button type="button" size="sm" onClick={closeMenu}>Cancel</Button>
        <Button type="button" size="sm" variant="primary" onClick={() => { closeMenu(); void run(); }}>{label}</Button>
      </div>
    </div>
  );
}

const s = stylex.create({
  box: { display: "flex", flexDirection: "column", gap: space["--space-12"], width: 260, padding: space["--space-12"] },
  text: { margin: 0, fontFamily: type["--font"], fontSize: type["--font-size-sm"], fontWeight: type["--weight-regular"], lineHeight: "19px", color: color["--text-tip"] },
  foot: { display: "flex", justifyContent: "flex-end", gap: space["--space-8"] },
});
