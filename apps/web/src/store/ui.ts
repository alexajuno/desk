// What the app's screen holds besides the data: the row in focus (hover, or J and K, as in Linear), an open editor, the
// shortcuts panel, and changes shown before the server has them.
import { action, makeObservable, observable } from "mobx";
import type { Field } from "../lib/desk";

type Painted = Field | "waiting_on";

class UI {
  focused: string | null = null; // the slug of the row in focus
  byMouse = false;
  editing = false;
  keysOpen = false;
  overrides = observable.map<string, Partial<Record<Painted, string>>>();

  constructor() {
    makeObservable(this, {
      focused: observable, byMouse: observable, editing: observable, keysOpen: observable,
      focus: action, setEditing: action, setKeys: action, paint: action, unpaint: action,
    });
  }

  focus(slug: string | null, byMouse = false) {
    this.focused = slug;
    this.byMouse = byMouse;
  }

  setEditing(on: boolean) {
    this.editing = on;
  }

  setKeys(open: boolean) {
    this.keysOpen = open;
  }

  // A change shows at once, then is saved, then the page draws what the server holds (desk.js paint).
  paint(slug: string, field: Painted, value: string) {
    this.overrides.set(slug, { ...this.overrides.get(slug), [field]: value });
  }

  unpaint(slug: string) {
    this.overrides.delete(slug);
  }
}

export const ui = new UI();

// The pages showing now: each registers how to draw itself again, which an action calls once it saved.
const reloaders = new Set<() => Promise<void>>();
export function onReload(fn: () => Promise<void>) {
  reloaders.add(fn);
  return () => { reloaders.delete(fn); };
}
export const reloadPages = () => Promise.all([...reloaders].map((fn) => fn()));
