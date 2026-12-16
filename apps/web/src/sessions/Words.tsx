import * as stylex from "@stylexjs/stylex";
import { useMemo, useRef } from "react";
import { markdown } from "../lib/markdown";
import { join, sx } from "../ui/sx";
import { color } from "../ui/tokens.stylex";
import { inMessage } from "./inMessage";
import { useEvenPace, useFadeIn } from "./pace";

type Props = { text: string; msg?: string; streaming?: boolean; xstyle?: stylex.StyleXStyles };

export const Words = ({ by, ...rest }: Props & { by: "you" | "claude" }) =>
  by === "claude" ? <Written {...rest} /> : <div {...sx("reply body", rest.xstyle, s.yours)}>{inMessage(rest.text)}</div>;

function Written({ text: all, msg, streaming = false, xstyle }: Props) {
  const text = useEvenPace(all, streaming);
  const html = useMemo(() => markdown(text), [text]);
  const el = useRef<HTMLDivElement>(null);
  useFadeIn(el, html, msg, streaming);
  return <div ref={el} {...sx(join("reply body", streaming && "streaming"), xstyle, s.written)} dangerouslySetInnerHTML={{ __html: html }} />;
}

const s = stylex.create({
  yours: { whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
  written: { "--block-bg": color["--code-bg"], whiteSpace: "normal", overflowWrap: "anywhere" },
});
