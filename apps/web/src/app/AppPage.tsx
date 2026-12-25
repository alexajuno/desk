import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { type LoaderFunctionArgs, useParams } from "react-router";
import { Button, useStore } from "luic";
import { BarApps } from "../frame/Apps";
import { appOf, apps } from "../store/apps";
import { Bar, BarTitle, Scroll } from "../ui/Page";
import { color, space, type } from "../ui/tokens.stylex";
import { appAt } from "./define";
import { load } from "./modules";

export const moduleIn = ({ params }: LoaderFunctionArgs) => load(params.app ?? "").then(() => null, () => null);

export const AppPage = observer(function AppPage() {
  const { app: id = "" } = useParams();
  const { id: held, page: Page } = appAt(`/${id}`);
  return held === id && Page ? <Page /> : <Missing id={id} />;
});

function Missing({ id }: { id: string }) {
  useStore(apps.list);
  const name = appOf(id)?.name;
  useEffect(() => { document.title = `${name ?? "Nothing here"} · desk`; }, [name]);
  return (
    <>
      <Bar crumb={<><BarApps /><BarTitle>{name ?? "Nothing here"}</BarTitle></>} />
      <Scroll>
        <div {...stylex.props(s.page)}>
          <h1 {...stylex.props(s.title)}>{name ? `${name} did not load` : "There is no page at this address"}</h1>
          <p {...stylex.props(s.line)}>{name ? "Load the page again to try once more." : "If it was an extension's, switch it on in Extensions."}</p>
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
