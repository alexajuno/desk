import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { setNavigate } from "./app/nav";
import { router } from "./app/routes";
import { watchMesh } from "./frame/mesh";
import { watchTheme } from "./frame/theme";
import { startPush } from "./lib/push";
import { startFrame } from "./store/frame";
import { startInbox } from "./store/inbox";
import { issues } from "./store/issues";
import { connect } from "./sync/socket";
import { installTooltips } from "./ui/tooltip";
// desk's look: one global stylesheet, Linear's themes as measured (styles/desk.css), and the corner's session buttons'.
import "./ui/tokens.stylex";
import "./styles/tokens.css";
import "./styles/desk.css";
import "./styles/editor.css";
import "./styles/sessions.css";
import "./styles/dock.css";
import "./styles/prose.css";
import "./styles/phone.css";
import "./styles/harness.css";
import "./styles/jetbrains.css";
import "./styles/noel.css";
import "./index.css";

watchTheme();
watchMesh();
installTooltips();
connect(issues);
startFrame();
startInbox();
void startPush().catch((error) => console.error("push", error));
setNavigate((to, opts) => router.navigate(to, opts));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
