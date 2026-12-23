import * as stylex from "@stylexjs/stylex";
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { useSplash } from "../app/splash";
import { ListEmpty } from "../lists/parts";
import { Bar, BarTitle, Scroll } from "../ui/Page";
import { KeeperView } from "./KeeperView";
import { life } from "./store";

export const LifePage = observer(function LifePage() {
  useEffect(() => { document.title = "Keeper · desk"; }, []);
  useSplash(!life.known);
  return (
    <>
      <Bar crumb={<BarTitle>Keeper</BarTitle>} />
      <Scroll>{life.on ? <KeeperView /> : life.known && <div {...stylex.props()}><ListEmpty>Keeper is off. Turn it on in Extensions.</ListEmpty></div>}</Scroll>
    </>
  );
});
