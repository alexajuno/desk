import { LinkAs, setIcons } from "luic";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { define } from "./app/define";
import { watchModules } from "./app/modules";
import { AppLink, setNavigate } from "./app/nav";
import { router } from "./app/routes";
import { desk } from "./desk/app";
import { watchMesh } from "./frame/mesh";
import { watchTheme } from "./frame/theme";
import { startPush } from "./lib/push";
import { startFrame } from "./store/frame";
import { startInbox } from "./store/inbox";
import { issues } from "./store/issues";
import { startAhead } from "./sync/ahead";
import { keepEarly } from "./sync/early";
import { watchApp } from "./sync/newer";
import { connect } from "./sync/socket";
import { CHEVRON, CROSS, GLYPH, LEFT, MORE_ICON, RIGHT, SELECT_CARET, TICK, TRIANGLE } from "./ui/icons";
import { installTooltips } from "./ui/tooltip";
import "./ui/tokens.stylex";
import "./styles/tokens.css";
import "./styles/desk.css";
import "./styles/dock.css";
import "./styles/prose.css";
import "./styles/phone.css";
import "./styles/jetbrains.css";
import "./styles/noel.css";
import "./index.css";

setIcons({ ...GLYPH, chevron: CHEVRON, left: LEFT, right: RIGHT, more: MORE_ICON, remove: CROSS, selectCaret: SELECT_CARET, tick: TICK, triangle: TRIANGLE });
define(desk);
watchTheme();
watchMesh();
installTooltips();
watchApp(router);
connect(issues);
keepEarly();
startAhead();
startFrame();
startInbox();
void startPush().catch((error) => console.error("push", error));
setNavigate((to, opts) => router.navigate(to, opts));
watchModules();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LinkAs value={AppLink}>
      <RouterProvider router={router} />
    </LinkAs>
  </StrictMode>,
);
