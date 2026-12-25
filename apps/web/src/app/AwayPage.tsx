import * as stylex from "@stylexjs/stylex";
import { useEffect } from "react";
import { useParams } from "react-router";
import { Button, useStore } from "luic";
import { BarApps } from "../frame/Apps";
import { appOf, apps } from "../store/apps";
import { Bar, BarTitle, Scroll } from "../ui/Page";
import { color, space, type } from "../ui/tokens.stylex";

const AGAIN = 2000;

export function AwayPage() {
  const { app: id = "" } = useParams();
  useStore(apps.list);
  const name = appOf(id)?.name ?? "This app";
  useEffect(() => { document.title = `${name} · desk`; }, [name]);
  useEffect(() => {
    const timer = setInterval(async () => {
      const res = await fetch(location.href, { headers: { accept: "application/json" } }).catch(() => null);
      if (res?.ok) location.reload();
    }, AGAIN);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      <Bar crumb={<><BarApps /><BarTitle>{name}</BarTitle></>} />
      <Scroll>
        <div {...stylex.props(s.page)}>
          <h1 {...stylex.props(s.title)}>{name} is not answering</h1>
          <p {...stylex.props(s.line)}>It opens here as soon as it does.</p>
          <Button type="button" onClick={() => location.reload()}>Try again</Button>
        </div>
      </Scroll>
    </>
  );
}

const s = stylex.create({
  page: { display: "flex", flexDirection: "column", alignItems: "center", gap: space["--space-6"], paddingBlock: "28vh 0", paddingInline: space["--space-24"], textAlign: "center" },
  title: { margin: 0, fontSize: type["--font-size-md"], fontWeight: type["--weight-medium"], color: color["--text-1"] },
  line: { marginTop: 0, marginInline: 0, marginBottom: space["--space-10"], fontSize: type["--font-size-sm"], color: color["--text-3"] },
});
