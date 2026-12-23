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
