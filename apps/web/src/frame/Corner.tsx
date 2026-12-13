// The pill of a chat you left, above a phone's tabs. A wider screen shows no corner since 3 Nov ("i talked
// about the new session and the session tab", the user): Ctrl Shift O starts a session, and the search finds a chat.
import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useLocation } from "react-router";
import { DockPill } from "../sessions/Dock";
import { dock } from "../store/dock";
import { media } from "../ui/media.stylex";
import { sx } from "../ui/sx";
import { part } from "../ui/tokens.stylex";

export const Corner = observer(function Corner() {
  const { pathname } = useLocation();
  const covered = Boolean(dock.center && dock.session) || /^\/sessions\/(?!new$)[^/]+$/.test(pathname);
  return (
    <div {...sx("corner", s.corner, covered && s.hidden)}>
      <DockPill />
    </div>
  );
});

const s = stylex.create({
  corner: {
    position: "fixed",
    left: { default: null, [media.phone]: 8 },
    right: 8,
    bottom: { default: "calc(var(--status-bar-h) - 4px)", [media.phone]: `calc(${part["--floor"]} + 8px)` },
    zIndex: 15,
    display: { default: "none", [media.phone]: "flex" },
    justifyContent: { default: null, [media.phone]: "center" },
    gap: 2,
    pointerEvents: { default: null, [media.phone]: "none" },
  },
  hidden: { display: "none" },
});
