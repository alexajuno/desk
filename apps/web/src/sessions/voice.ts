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

const RETRY = 300;
const GIVE_UP = 5;

export type Lang = "en" | "vi";

export type Ear = {
  append: (words: string) => void;
  text: () => string;
};

const tagFor = (l: Lang) => (l === "vi" ? "vi-VN" : navigator.language?.startsWith("en") ? navigator.language : "en-US");
const firstLang = (): Lang => (localStorage.voiceLang ?? navigator.language ?? "").startsWith("vi") ? "vi" : "en";

class Voice {
  session: LiveSession | null = null;
  heard = "";
  lang: Lang = firstLang();
  private ear: Ear | null = null;
  private rec: Recognition | null = null;
  private failing = 0;

  constructor() {
    makeObservable<Voice, "hear">(this, {
      session: observableRef, heard: observable, lang: observable,
      start: action, stop: action, switchLang: action, hear: action,
    });
  }

  start(s: LiveSession, ear: Ear) {
    this.stop();
    this.session = s;
    this.ear = ear;
    this.failing = 0;
    this.listen(true);
  }

  stop() {
    this.listen(false);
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

  private listen(on: boolean) {
    if (on === Boolean(this.rec) || (on && !(Recognizer && this.session))) return;
    if (!on) {
      const r = this.rec;
      this.rec = null;
      r?.abort();
      this.hear("", "");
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
    this.heard = interim;
    if (final) this.ear?.append(final);
  }

  private give(why: string) {
    toast(why);
    runInAction(() => this.stop());
  }
}

export const voice = new Voice();
