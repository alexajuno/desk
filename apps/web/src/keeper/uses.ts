import * as stylex from "@stylexjs/stylex";
import { color } from "../ui/tokens.stylex";

export const fill = stylex.create({
  labour: { backgroundColor: color["--use-labour"] },
  investment: { backgroundColor: color["--use-investment"] },
  leisure: { backgroundColor: color["--use-leisure"] },
  sleep: { backgroundColor: color["--use-sleep"] },
  other: { backgroundColor: color["--use-other"] },
});

export const soft = stylex.create({
  labour: { backgroundColor: color["--use-labour-soft"], borderColor: color["--use-labour"] },
  investment: { backgroundColor: color["--use-investment-soft"], borderColor: color["--use-investment"] },
  leisure: { backgroundColor: color["--use-leisure-soft"], borderColor: color["--use-leisure"] },
  sleep: { backgroundColor: color["--use-sleep-soft"], borderColor: color["--use-sleep"] },
  other: { backgroundColor: color["--use-other-soft"], borderColor: color["--use-other"] },
});

export const arc = stylex.create({
  labour: { stroke: color["--use-labour"] },
  investment: { stroke: color["--use-investment"] },
  leisure: { stroke: color["--use-leisure"] },
  sleep: { stroke: color["--use-sleep"] },
  other: { stroke: color["--use-other"] },
});

export const spend = stylex.create({
  food: { backgroundColor: color["--label-4"] },
  shopping: { backgroundColor: color["--label-6"] },
  going_out: { backgroundColor: color["--label-1"] },
});

export const pay = stylex.create({
  room: { stroke: color["--use-sleep"], backgroundColor: color["--use-sleep"] },
  savings: { stroke: color["--use-investment"], backgroundColor: color["--use-investment"] },
  everyday: { stroke: color["--use-leisure"], backgroundColor: color["--use-leisure"] },
  subscriptions: { stroke: color["--label-6"], backgroundColor: color["--label-6"] },
  tax: { stroke: color["--use-other"], backgroundColor: color["--use-other"] },
});
