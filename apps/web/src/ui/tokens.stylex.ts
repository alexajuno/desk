import * as stylex from "@stylexjs/stylex";

export const reinColor = stylex.defineVars({
  "--text-error": "#f2994a",
  "--state-triage": "#fc7840", /* Linear's Triage, from its own code (defaultTriageState), 31 Dec */
  "--skill-text": "#6da7ec", /* a skill named in the composer: claude.ai's --cds-text-accent, measured on its composer's skill chip, 19 Oct, at 2x */
  "--diff-pick-bg": "rgb(94 105 209 / 0.22)", /* lines picked to comment on: the accent over the line's own tint, rein's own */
  "--border-shot": "rgba(127,127,127,0.25)",
  /* Slack's mark (ui/icons.tsx, slackMark), in Slack's own brand colours, the same in light and dark as Slack's is */
  "--slack-red": "#e01e5a",
  "--slack-blue": "#36c5f0",
  "--slack-green": "#2eb67d",
  "--slack-yellow": "#ecb22e",
  "--jira-blue": "#2684ff", /* Jira's mark (ui/icons.tsx, jiraMark), Atlassian's blue */
});

export const reinPart = stylex.defineVars({
  "--tabs-h": "env(safe-area-inset-bottom, 0px)",
});
