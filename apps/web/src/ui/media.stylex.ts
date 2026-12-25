import * as stylex from "@stylexjs/stylex";

export const media = stylex.defineConsts({
  phone: "@media (max-width: 640px)",
  desk: "@media (min-width: 641px)",
  touch: "@media (hover: none)",
  narrow: "@media (max-width: 1080px)",
  still: "@media (prefers-reduced-motion: reduce)",
});
