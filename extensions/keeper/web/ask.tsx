import { GLYPH } from "luic";
import type { Action } from "@desk/app/define";
import { newSession } from "@desk/sessions/Dock";
import { asksToBuy, priced } from "./read";

export function purchase(text: string): Action[] {
  const asked = asksToBuy(text);
  if (!asked || asked.price === null) return [];
  const question = `can I buy ${asked.what} for ${priced(asked.price)}?`;
  return [{ id: "keeper-buy", icon: GLYPH.tag, label: `C${question.slice(1)}`, says: "Ask keeper", group: "Keeper", run: () => void newSession(`@keeper ${question}`) }];
}

export const everywhere = (): Action[] => [
  { id: "keeper-tell", icon: GLYPH.chat, label: "Tell keeper…", also: "life log hours cash paid buy spend wish", group: "Keeper", run: () => newSession("@keeper ") },
];
