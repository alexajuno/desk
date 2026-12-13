import * as stylex from "@stylexjs/stylex";

export const media = stylex.defineConsts({
  phone: "@media (max-width: 640px)",
  desk: "@media (min-width: 641px)",
  touch: "@media (hover: none)",
  still: "@media (prefers-reduced-motion: reduce)",
});
