// What the app's screen holds besides the data: an open editor, the shortcuts panel, and changes shown before the
// server has them.
import { action, makeObservable, observable } from "mobx";

type Painted = "state";

class UI {
  editing = false;
  keysOpen = false;
  overrides = observable.map<string, Partial<Record<Painted, string>>>();

  constructor() {
    makeObservable(this, { editing: observable, keysOpen: observable, setEditing: action, setKeys: action, paint: action, unpaint: action });
  }

  setEditing(on: boolean) {
    this.editing = on;
  }

  setKeys(open: boolean) {
    this.keysOpen = open;
  }

  // A change shows at once, then is saved, then the page draws what the server holds.
  paint(key: string, field: Painted, value: string) {
    this.overrides.set(key, { ...this.overrides.get(key), [field]: value });
  }

  unpaint(key: string) {
    this.overrides.delete(key);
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
