import { GLYPH, type Shortcut } from "luic";
import { toggleAside } from "@desk/frame/Aside";
import { look, now, place, show, step } from "./page";
import { openDisplay, openFilter } from "./Tools";
import { find } from "./Payments";
import { make } from "./view";

export const DO = {
  add: { name: "Create new…", keys: "C", icon: GLYPH.plus, run: () => make(), words: "add event spend wish" },
  agent: { name: "Agent", keys: "Ctrl J", icon: GLYPH.chat, run: toggleAside, words: "chat tell ask keeper" },
  time: { name: "Time", keys: "G T", icon: GLYPH.calendar, run: () => look("time"), group: "Go to", words: "calendar hours" },
  analytics: { name: "Analytics", keys: "G A", icon: GLYPH.chart, run: () => look("analytics"), group: "Go to", words: "focus hours apps numbers totals" },
  money: { name: "Money", keys: "G M", icon: GLYPH.wallet, run: () => look("money"), group: "Go to", words: "spending budget" },
  payments: { name: "Payments", keys: "G P", icon: GLYPH.receipt, run: () => look("payments"), group: "Go to", words: "bought spent list" },
  runway: { name: "Runway", keys: "G R", icon: GLYPH.hourglass, run: () => look("runway"), group: "Go to", words: "savings free" },
  wishes: { name: "Wishes", keys: "G W", icon: GLYPH.star, run: () => look("wishes"), group: "Go to", words: "buy want" },
  now: { name: "Today", keys: "T", icon: GLYPH.clock, run: now, group: "Go to", words: "now" },
  before: { name: "Before", keys: "←", also: "K", icon: GLYPH.left, run: () => step(-1), group: "Go to", words: "previous earlier" },
  after: { name: "After", keys: "→", also: "J", icon: GLYPH.right, run: () => step(1), group: "Go to", words: "next later" },
  filter: { name: "Filter", keys: "F", icon: GLYPH.filter, run: openFilter, group: "Show" },
  display: { name: "Display", keys: "Shift V", icon: GLYPH.sliders, run: openDisplay, group: "Show", words: "options" },
  find: { name: "Find a payment", keys: "/", icon: GLYPH.search, run: find, group: "Show", words: "search spend bought" },
  day: { name: "Day", keys: "D", icon: GLYPH.calendar, run: () => show("day"), group: "Show" },
  week: { name: "Week", keys: "W", icon: GLYPH.calendar, run: () => show("week"), group: "Show" },
  month: { name: "Month", keys: "M", icon: GLYPH.calendar, run: () => show("month"), group: "Show" },
} satisfies Record<string, Shortcut>;

const only: [Shortcut[], string[]][] = [[[DO.day, DO.week, DO.month], ["time", "analytics"]], [[DO.display], ["time", "analytics", "payments"]], [[DO.filter], ["time", "money", "payments"]]];
export const listed = () => Object.values<Shortcut>(DO).filter((c) => only.every(([some, views]) => !some.includes(c) || views.includes(place.get().view)));
