import { action, makeObservable, observable, observableRef, runInAction } from "mobx";
import { toast } from "luic";
import type { LiveSession } from "./live";
import { listen } from "./mic";
import { commandIn } from "./voiceMatch";

export const PAUSE = 1200;
export const COUNTDOWN = 2500;
const RETRY = 300;
const GIVE_UP = 5;
const HELD = 30_000;

export type Ear = {
  append: (words: string) => void;
  text: () => string;
  send: () => void;
  clear: () => void;
  put: (text: string) => void;
  auto: () => boolean;
};

class Voice {
  session: LiveSession | null = null;
  listening = false;
  ear: Ear | null = null;
  onCommand: (command: string, said: string) => void = () => {};
  heard = "";
  hearing = false;
  level = 0;
  counting = false;
  private auto = false;
  private left = "";
  private base = "";
  private pause = 0;
  private due = 0;
  private carrying = false;
  private mic: (() => void) | null = null;
  private failing = 0;

  constructor() {
    makeObservable<Voice, "hear" | "loud" | "arm" | "fire">(this, {
      session: observableRef, listening: observable, heard: observable, hearing: observable, counting: observable,
      start: action, stop: action, finish: action, discard: action, attach: action, release: action, touch: action, cancel: action, changed: action, hear: action, loud: action, arm: action, fire: action,
    });
  }

  start(s: LiveSession, ear: Ear) {
    this.stop();
    this.session = s;
    this.ear = ear;
    this.listening = true;
    this.carrying = false;
    this.failing = 0;
    this.auto = false;
    this.left = this.base = "";
    this.listen(true);
  }

  stop() {
    this.listening = false;
    this.hearing = false;
    this.listen(false);
    this.cancel();
    this.session = null;
    this.ear = null;
  }

  finish() {
    this.keep();
    this.stop();
  }

  discard() {
    const { ear, left, base } = this;
    this.stop();
    if (ear && left && ear.text() === left) ear.put(base);
  }

  attach(s: LiveSession, ear: Ear) {
    if (!this.listening || this.session) return;
    this.session = s;
    this.ear = ear;
    this.carrying = false;
    this.auto = false;
    this.left = this.base = "";
  }

  release(s: LiveSession) {
    if (this.session !== s) return;
    if (!this.carrying) return this.stop();
    this.cancel();
    this.session = null;
    this.ear = null;
    this.auto = false;
  }

  carry() {
    this.carrying = true;
  }

  settle() {
    this.carrying = false;
  }

  touch() {
    this.auto = false;
    this.cancel();
  }

  cancel() {
    clearTimeout(this.pause);
    clearTimeout(this.due);
    this.counting = false;
  }

  changed(text: string) {
    if (this.counting && text !== this.left) this.cancel();
  }

  private listen(on: boolean) {
    if (on === Boolean(this.mic) || (on && !this.listening)) return;
    if (!on) {
      const close = this.mic;
      this.mic = null;
      close?.();
      this.level = 0;
      this.hear([], "");
      this.cancel();
      return;
    }
    const since = Date.now();
    this.mic = listen(({ interim = "", final = "" }) => {
      this.failing = 0;
      this.hear([final.trim()].filter(Boolean), interim.trim());
    }, (end, why) => {
      this.mic = null;
      this.level = 0;
      this.keep();
      if (end === "blocked") return this.give("desk can't use the microphone here. Allow it for this page, then press the mic again.");
      if (end === "missing") return this.give("No microphone was found.");
      if (end === "unset") return this.give(why);
      this.failing = Date.now() - since > HELD ? 0 : this.failing + 1;
      if (this.failing >= GIVE_UP) return this.give(`Dictation keeps failing, so the mic is off. ${why}`.trim());
      if (this.failing > 1) runInAction(() => { this.hearing = false; });
      window.setTimeout(() => this.listen(true), RETRY * (this.failing + 1));
    }, (level) => this.loud(level));
  }

  private loud(level: number) {
    this.hearing = true;
    this.level = level;
  }

  private keep() {
    this.hear([this.heard].filter(Boolean), "");
  }

  private hear(finals: string[], interim: string) {
    const ear = this.ear, spoke = Boolean(finals.length || interim || this.heard);
    if (finals.length || interim) this.cancel();
    this.heard = commandIn(interim) === null ? interim : "";
    if (!spoke) return;
    const words = finals.filter((f) => commandIn(f) === null).join(" ");
    if (words && ear) {
      const before = ear.text();
      if (before !== this.left) this.base = before;
      this.auto = !before.trim() || (this.auto && before === this.left);
      ear.append(words);
      this.left = ear.text();
    } else if (words) toast(`No chat here to type into. Heard “${words}”`);
    clearTimeout(this.pause);
    const commands = finals.flatMap((said) => {
      const command = commandIn(said);
      return command === null ? [] : [{ command, said }];
    });
    if (commands.length) {
      this.auto = false;
      for (const { command, said } of commands) {
        if (words) window.setTimeout(() => this.onCommand(command, said));
        else this.onCommand(command, said);
      }
    } else if (ear && !interim) this.pause = window.setTimeout(() => this.arm(), PAUSE);
  }

  private sendable() {
    return Boolean(this.auto && this.ear?.auto() && this.ear.text() === this.left);
  }

  private arm() {
    if (this.counting || !this.sendable()) return;
    this.counting = true;
    this.due = window.setTimeout(() => this.fire(), COUNTDOWN);
  }

  private fire() {
    this.counting = false;
    if (!this.sendable()) return;
    this.auto = false;
    this.ear!.send();
  }

  private give(why: string) {
    toast(why);
    runInAction(() => this.stop());
  }
}

export const voice = new Voice();

for (const type of ["pointerdown", "keydown"]) addEventListener(type, () => voice.settle(), true);
