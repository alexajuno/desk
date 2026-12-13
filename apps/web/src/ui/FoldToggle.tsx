import * as stylex from "@stylexjs/stylex";
import { cloneElement } from "react";
import { TRIANGLE } from "./icons";
import { sx } from "./sx";
import { color, motion, radius, space, type } from "./tokens.stylex";

export function FoldToggle() {
  return (
    <button type="button" data-ui="fold-toggle" aria-label="Collapse section" aria-expanded="true" {...sx("sec-toggle", s.toggle, stylex.defaultMarker())}>
      {cloneElement(TRIANGLE, stylex.props(s.triangle))}
    </button>
  );
}

export const foldHead = stylex.create({
  head: { position: "relative", cursor: "pointer" },
});

const s = stylex.create({
  toggle: {
    position: "absolute",
    left: -24,
    top: "50%",
    translate: "0 -50%",
    boxSizing: "border-box",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: space["--space-6"],
    width: 20,
    height: 20,
    padding: 2,
    borderWidth: 0,
    borderStyle: "none",
    borderColor: "currentcolor",
    borderRadius: radius["--radius-pill"],
    backgroundColor: "transparent",
    backgroundPosition: "0px 0px",
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    whiteSpace: "nowrap",
    color: {
      default: color["--group-toggle"],
      ":hover": color["--text-2"],
      [stylex.when.ancestor(":hover")]: color["--text-2"],
    },
    cursor: "pointer",
    transitionProperty: "background-color, color",
    transitionDuration: `${motion["--duration-quick"]}, ${motion["--duration-quick"]}`,
    transitionTimingFunction: "ease, ease",
    transitionDelay: "0s, 0s",
  },
  triangle: {
    fill: "currentColor",
    transform: { default: "rotate(90deg)", [stylex.when.ancestor("[aria-expanded=\"false\"]")]: "none" },
    transitionProperty: "transform",
    transitionDuration: motion["--duration-state"],
  },
});
