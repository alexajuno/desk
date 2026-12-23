import type { Action } from "../search/actions";
import { newSession } from "../sessions/Dock";
import { GLYPH } from "../ui/icons";
import { asksToBuy } from "./read";
import { keeper } from "./store";
import { money } from "./words";

export function purchase(text: string): Action[] {
  const asked = keeper.on ? asksToBuy(text) : null;
  if (!asked || asked.price === null) return [];
  const question = `can I buy ${asked.what} for ${money(asked.price)}?`;
  return [{ id: "keeper-buy", icon: GLYPH.tag, label: `C${question.slice(1)}`, says: "Ask keeper", group: "Keeper", run: () => void newSession(`@keeper ${question}`) }];
}
