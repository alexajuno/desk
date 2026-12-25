import { inField, pressed, type Shortcut } from "luic";
import type { Action, AppDef, KeyGroup } from "@desk/app/define";
import { chatHere, scrollChat } from "@desk/frame/chatKeys";
import { guide } from "@desk/sessions/guides";
import { everywhere, purchase } from "./ask";
import { keeperGuide } from "./chat";
import { DO, listed } from "./commands";
import { Create } from "./Create";
import { Asked } from "./Decision";
import { ask, decision, HOME, send, VIEWS, type View, warm } from "./page";
import { KeeperPage } from "./Page";
import { waiting } from "./Waiting";

const spoken = (keys: string) => (/^[GO] ./.test(keys) ? keys.split(" ").join(" then ") : keys);
const action = (id: string, { name, keys, icon, run, words, group }: Shortcut): Action => ({ id: `keeper-${id}`, icon, label: name, also: words, hint: keys && spoken(keys), group: group ?? "Create", run });
const own = (Object.entries(DO) as [keyof typeof DO, Shortcut][]).filter(([id, { keys }]) => id !== "add" && !/^[GO] ./.test(keys));
const page = (view: View, rail = true) => ({
  id: view, name: DO[view].name, keys: spoken(DO[view].keys), icon: DO[view].icon, also: DO[view].words, rail, to: `${HOME}/${view === "time" ? "" : view}`, run: DO[view].run,
  count: () => 0, waits: () => Boolean(decision.get()) && waiting() === view,
});
const row = ({ name, keys, also }: Shortcut): [string, string] => [name, also ? `${spoken(keys)} or ${also}` : spoken(keys)];

function onKey(e: KeyboardEvent) {
  const key = pressed(e);
  if (!key || inField(e)) return;
  if (chatHere() && scrollChat(e)) return e.preventDefault();
  const found = [DO.add, ...listed()].find((s: Shortcut) => s.keys === key || s.also === key);
  if (!found) return;
  e.preventDefault();
  if (!e.repeat || found === DO.before || found === DO.after) found.run();
}

const keys: KeyGroup[] = [
  ["Keeper", [...own.filter(([id]) => id !== "agent").map(([, s]) => row(s)), ["Remove the open event", "Backspace"], ["Undo", "Ctrl Z"]]],
];

export const app: AppDef = {
  id: "keeper",
  name: "Keeper",
  home: HOME,
  pages: [...VIEWS.flatMap((view) => (view === "money" ? [page(view), page("payments", false)] : [page(view)]))],
  create: () => [action("add", DO.add)],
  creates: ["Create an event, a spend or a wish", "C"],
  commands: () => listed().filter((s) => s !== DO.add && !/^[GO] ./.test(s.keys)).map((s) => action(s.name.toLowerCase().replace(/\W+/g, "-"), s)),
  navigation: [],
  keys,
  onKey,
  page: KeeperPage,
  over: Create,
  inbox: { id: "keeper", pane: Asked },
  suggest: purchase,
  everywhere,
  chat: {
    agent: "keeper",
    session: async () => (await ask<{ session: string | null }>("agent/chat")).session,
    keep: (session) => send("agent/chat", { session }),
  },
  start() {
    const unguide = guide(keeperGuide);
    void warm();
    return unguide;
  },
};
