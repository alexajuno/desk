import * as stylex from "@stylexjs/stylex";
import { cloneElement, type ReactElement } from "react";
import { sx } from "./sx";
import { color, radius, type } from "./tokens.stylex";

export function Thumb({ url, name, kind, reading, fileIcon, removeIcon, onRemove }: {
  url?: string;
  name: string;
  kind: string;
  reading: boolean;
  fileIcon: ReactElement<{ className?: string }>;
  removeIcon: ReactElement;
  onRemove: () => void;
}) {
  return (
    <span title={name} {...stylex.props(s.thumb, !url && s.file)}>
      {url ? <img src={url} alt="" {...stylex.props(s.img, reading && s.reading)} /> : (
        <>
          {reading ? <span {...stylex.props(s.spin, s.fileSpin)} /> : cloneElement(fileIcon, sx("glyph", s.fileIcon))}
          <span {...stylex.props(s.name)}>{name}</span>
          <span {...stylex.props(s.kind)}>{kind}</span>
        </>
      )}
      {url && reading && <span {...stylex.props(s.spin, s.imageSpin)} />}
      <button type="button" title="Remove" onClick={onRemove} {...stylex.props(s.remove)}>{removeIcon}</button>
    </span>
  );
}

const rise = stylex.keyframes({ from: { opacity: 0, transform: "translateY(4px)" }, to: { opacity: 1, transform: "none" } });
const turn = stylex.keyframes({ to: { transform: "rotate(1turn)" } });

const s = stylex.create({
  thumb: {
    position: "relative",
    width: 56,
    height: 56,
    overflow: "hidden",
    borderRadius: radius["--radius-field"],
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: color["--border-2"],
    animationName: rise,
    animationDuration: "0.15s",
    animationTimingFunction: "ease",
  },
  file: {
    width: "auto",
    maxWidth: 220,
    display: "grid",
    gridTemplateColumns: "16px minmax(0, 1fr)",
    columnGap: 8,
    alignContent: "center",
    boxSizing: "border-box",
    paddingBlock: 0,
    paddingRight: 28,
    paddingLeft: 10,
  },
  img: { width: "100%", height: "100%", objectFit: "cover" },
  reading: { opacity: 0.6 },
  fileIcon: { gridRow: "1 / 3", color: color["--text-3"] },
  name: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontFamily: type["--font"],
    fontSize: type["--font-size-xs"],
    fontWeight: type["--weight-medium"],
    lineHeight: "16px",
    color: color["--text-1"],
  },
  kind: { fontFamily: type["--font"], fontSize: 11, fontWeight: type["--weight-regular"], lineHeight: "15px", color: color["--text-3"] },
  spin: {
    display: "grid",
    placeItems: "center",
    "::before": {
      content: '""',
      width: 12,
      height: 12,
      boxSizing: "border-box",
      borderRadius: "50%",
      borderWidth: 1.5,
      borderStyle: "solid",
      borderColor: color["--border-3"],
      borderTopColor: color["--text-1"],
      animationName: turn,
      animationDuration: "0.7s",
      animationTimingFunction: "linear",
      animationIterationCount: "infinite",
    },
  },
  imageSpin: {
    position: "absolute",
    top: "50%",
    left: "50%",
    width: 22,
    height: 22,
    marginTop: -11,
    marginRight: 0,
    marginBottom: 0,
    marginLeft: -11,
    borderRadius: "50%",
    backgroundColor: color["--bg-pop"],
  },
  fileSpin: { gridRow: "1 / 3" },
  remove: {
    position: "absolute",
    top: 3,
    right: 3,
    width: 18,
    height: 18,
    padding: 0,
    justifyContent: "center",
    backgroundColor: color["--bg-pop"],
    color: color["--text-2"],
  },
});
