import * as stylex from "@stylexjs/stylex";
import { line, use } from "./tokens.stylex";

export const fills = stylex.create({
  labour: { backgroundColor: use["--use-labour"] },
  investment: { backgroundColor: use["--use-investment"] },
  leisure: { backgroundColor: use["--use-leisure"] },
  sleep: { backgroundColor: use["--use-sleep"] },
  other: { backgroundColor: use["--use-other"] },
  event: { backgroundColor: use["--use-event"] },
  rest: { backgroundColor: use["--use-rest"] },
});

export const lineFills = stylex.create({
  food: { backgroundColor: line["--line-food"] },
  shopping: { backgroundColor: line["--line-shopping"] },
  going_out: { backgroundColor: line["--line-going-out"] },
});
