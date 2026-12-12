import { action, autorun, computed, makeObservable, observable, observableRef, reaction, runInAction, type IReactionDisposer } from "mobx";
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

const PAUSE = 3000;
const RETRY = 300;
const GIVE_UP = 5;

export type Phase = "listening" | "muted" | "working";

export type Lang = "en" | "vi";

const tagFor = (l: Lang) => (l === "vi" ? "vi-VN" : navigator.language?.startsWith("en") ? navigator.language : "en-US");
const firstLang = (): Lang => (localStorage.voiceLang ?? navigator.language ?? "").startsWith("vi") ? "vi" : "en";

class Voice {
  session: LiveSession | null = null;
  muted = false;
  heard = "";
  hush = false;
  lang: Lang = firstLang();
  sending = false;
  private said = "";
  private rec: Recognition | null = null;
  private pause = 0;
  private failing = 0;
  private stops: IReactionDisposer[] = [];

  constructor() {
    makeObservable<Voice, "heardNow">(this, {
      session: observableRef, muted: observable, heard: observable, hush: observable, sending: observable, lang: observable,
      busy: computed, phase: computed, shouldListen: computed, start: action, stop: action, tap: action, switchLang: action, heardNow: action,
    });
  }

  get busy() {
    const s = this.session;
    return Boolean(s && (s.working || s.pending.some((p) => !p.lost)));
  }

  get phase(): Phase {
    if ((this.busy || this.sending) && !this.hush) return "working";
    return this.muted ? "muted" : "listening";
  }

  get shouldListen() {
    return Boolean(this.session) && !this.muted && !this.sending && (!this.busy || this.hush);
  }

  start(s: LiveSession) {
    this.stop();
    this.session = s;
    this.muted = false;
    this.hush = false;
    this.stops = [
      reaction(() => this.busy, (busy) => {
        if (!busy) runInAction(() => (this.hush = false));
      }),
      autorun(() => this.listen(this.shouldListen)),
    ];
  }

  stop() {
    for (const d of this.stops) d();
    this.stops = [];
    this.listen(false);
    clearTimeout(this.pause);
    this.session = null;
    this.heard = "";
    this.said = "";
    this.sending = false;
  }

  tap() {
    if (this.phase === "working") {
      this.hush = true;
      this.muted = false;
      return;
    }
    this.muted = !this.muted;
  }

  switchLang() {
    this.lang = this.lang === "vi" ? "en" : "vi";
    localStorage.voiceLang = this.lang;
    if (!this.rec) return;
    this.listen(false);
    this.listen(this.shouldListen);
  }

  private listen(on: boolean) {
    if (on === Boolean(this.rec) || (on && !Recognizer)) return;
    if (!on) {
      const r = this.rec;
      this.rec = null;
      r?.abort();
      clearTimeout(this.pause);
      this.said = "";
      runInAction(() => (this.heard = ""));
      return;
    }
    const r = new Recognizer!();
    this.rec = r;
    r.continuous = true;
    r.interimResults = true;
    r.lang = tagFor(this.lang);
    r.onresult = (e) => {
      let final = "", interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) final += e.results[i][0].transcript;
        else interim += e.results[i][0].transcript;
      }
      this.failing = 0;
      this.said += final;
      this.heardNow(`${this.said}${interim}`.trim());
      clearTimeout(this.pause);
      if (this.heard) this.pause = window.setTimeout(() => void this.send(), PAUSE);
    };
    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      this.failing++;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") this.give("desk can't use the microphone here. Allow it for this page, then unmute.");
      else if (e.error === "audio-capture") this.give("No microphone was found.");
    };
    r.onend = () => {
      if (this.rec !== r) return;
      this.rec = null;
      if (this.failing >= GIVE_UP) return this.give("Speech recognition keeps failing, so the mic is muted.");
      window.setTimeout(() => this.listen(this.shouldListen), RETRY * (this.failing + 1));
    };
    try {
      r.start();
    } catch {
      this.rec = null;
    }
  }

  private heardNow(text: string) {
    this.heard = text;
  }

  private give(why: string) {
    toast(why);
    runInAction(() => (this.muted = true));
  }

  private async send() {
    const s = this.session, text = this.heard.trim();
    if (!s || !text) return;
    runInAction(() => {
      this.sending = true;
      this.hush = false;
      this.heard = "";
    });
    this.said = "";
    await s.send(text, []);
    runInAction(() => (this.sending = false));
  }
}

export const voice = new Voice();
