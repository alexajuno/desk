import * as stylex from "@stylexjs/stylex";

export const use = stylex.defineVars({
  "--use-labour": "var(--label-0)",
  "--use-investment": "var(--label-1)",
  "--use-leisure": "var(--label-4)",
  "--use-sleep": "var(--label-7)",
  "--use-other": "var(--text-5)",
  "--use-event": "var(--text-3)",
  "--use-rest": "color-mix(in srgb, var(--label-0) 45%, var(--bg-card))",
});

export const line = stylex.defineVars({
  "--line-food": "var(--label-4)",
  "--line-shopping": "var(--label-6)",
  "--line-going-out": "var(--label-1)",
});
