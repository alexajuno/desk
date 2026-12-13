import { action, makeObservable, observable, observableRef, runInAction } from "mobx";
import { toast } from "../ui/toast";
import type { LiveSession } from "./live";

type Result = { isFinal: boolean; 0: { transcript: string } };
type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<Result> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

const found = window as unknown as Record<string, (new () => Recognition) | undefined>;
const Recognizer = found.SpeechRecognition ?? found.webkitSpeechRecognition;

export const canTalk = Boolean(Recognizer);

export const PAUSE = 1200;
export const COUNTDOWN = 2500;
const RETRY = 300;
const GIVE_UP = 5;

export type Lang = "en" | "vi";

export type Ear = {
  append: (words: string) => void;
  text: () => string;
  send: () => void;
  auto: () => boolean;
};

const tagFor = (l: Lang) => (l === "vi" ? "vi-VN" : navigator.language?.startsWith("en") ? navigator.language : "en-US");
const firstLang = (): Lang => (localStorage.voiceLang ?? navigator.language ?? "").startsWith("vi") ? "vi" : "en";

class Voice {
  session: LiveSession | null = null;
  carry: string | null = null;
  heard = "";
  lang: Lang = firstLang();
  counting = false;
  private auto = false;
  private left = "";
  private pause = 0;
  private due = 0;
  private ear: Ear | null = null;
  private rec: Recognition | null = null;
  private failing = 0;

  constructor() {
    makeObservable<Voice, "hear" | "arm" | "fire">(this, {
      session: observableRef, heard: observable, lang: observable, counting: observable,
      start: action, stop: action, switchLang: action, touch: action, cancel: action, changed: action, hear: action, arm: action, fire: action,
    });
  }

  start(s: LiveSession, ear: Ear) {
    this.stop();
    this.session = s;
    this.ear = ear;
    this.failing = 0;
    this.auto = false;
    this.left = "";
    this.listen(true);
  }

  stop() {
    this.listen(false);
    this.cancel();
    this.session = null;
    this.ear = null;
  }

  switchLang() {
    this.lang = this.lang === "vi" ? "en" : "vi";
    localStorage.voiceLang = this.lang;
    if (!this.rec) return;
    this.listen(false);
    this.listen(true);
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
    if (on === Boolean(this.rec) || (on && !(Recognizer && this.session))) return;
    if (!on) {
      const r = this.rec;
      this.rec = null;
      r?.abort();
      this.hear("", "");
      this.cancel();
      return;
    }
    const r = new Recognizer!();
    this.rec = r;
    r.continuous = true;
    r.interimResults = true;
    r.lang = tagFor(this.lang);
    r.onresult = (e) => {
      if (this.rec !== r) return;
      let final = "", interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) final += e.results[i][0].transcript;
        else interim += e.results[i][0].transcript;
      }
      this.failing = 0;
      this.hear(final.trim(), interim.trim());
    };
    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      this.failing++;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") this.give("desk can't use the microphone here. Allow it for this page, then press the mic again.");
      else if (e.error === "audio-capture") this.give("No microphone was found.");
    };
    r.onend = () => {
      if (this.rec !== r) return;
      this.rec = null;
      this.hear("", "");
      if (this.failing >= GIVE_UP) return this.give("Speech recognition keeps failing, so the mic is off.");
      window.setTimeout(() => this.listen(true), RETRY * (this.failing + 1));
    };
    try {
      r.start();
    } catch {
      this.rec = null;
    }
  }

  private hear(final: string, interim: string) {
    const ear = this.ear, spoke = Boolean(final || interim || this.heard);
    if (final || interim) this.cancel();
    this.heard = interim;
    if (!ear || !spoke) return;
    if (final) {
      const before = ear.text();
      this.auto = !before.trim() || (this.auto && before === this.left);
      ear.append(final);
      this.left = ear.text();
    }
    clearTimeout(this.pause);
    if (!interim) this.pause = window.setTimeout(() => this.arm(), PAUSE);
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
