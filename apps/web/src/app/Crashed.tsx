// A page that crashed, in place of React Router's bare "Unexpected Application Error!". Most often the app a tab has
// meets a desk of another version, as after a landing restarts desk on new code, and a reload
// brings the app that matches: so it reloads once on its own, under the splash when desk was just opening. Crashing
// again within a minute shows the error, with a Reload button, rather than reloading in a loop.
import * as stylex from "@stylexjs/stylex";
import { useEffect } from "react";
import { useRouteError } from "react-router";
import { firstDrawn } from "./splash";
import { Button } from "../ui/Button";
import { color, space, type } from "../ui/tokens.stylex";

const AGAIN = 60_000; // ms within which a second crash stops the reloading

export function Crashed() {
  const error = useRouteError();
  const again = Date.now() - Number(sessionStorage.crashedAt ?? 0) < AGAIN;
  useEffect(() => {
    console.error(error);
    if (again) {
      firstDrawn(); // the error is the page: the splash goes
      return;
    }
    sessionStorage.crashedAt = Date.now();
    location.reload();
  }, [error, again]);
  if (!again) return null;
  return (
    <div {...stylex.props(s.page)}>
      <h1 {...stylex.props(s.title)}>This page crashed</h1>
      <p {...stylex.props(s.error)}>{error instanceof Error ? error.message : String(error)}</p>
      <Button variant="primary" type="button" onClick={() => location.reload()}>Reload</Button>
    </div>
  );
}

const s = stylex.create({
  page: {
    boxSizing: "border-box",
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: space["--space-12"],
    padding: space["--space-24"],
    textAlign: "center",
  },
  title: { margin: 0, fontSize: type["--font-size-lg"], fontWeight: type["--weight-medium"], color: color["--text-1"] },
  error: { margin: 0, maxWidth: "60ch", color: color["--text-3"], overflowWrap: "anywhere" },
});
