import { action, autorun, computed, makeObservable, observable, observableRef, reaction, runInAction, type IReactionDisposer } from "mobx";
import { toast } from "../ui/toast";
import type { Block, LiveSession } from "./live";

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

export const canTalk = Boolean(Recognizer) && "speechSynthesis" in window;

const PAUSE = 1300;
const RETRY = 300;
const GIVE_UP = 5;

export type Phase = "listening" | "muted" | "working" | "speaking";

type Streamed = { seen: string; fence: { open: boolean } };

const lang = () => navigator.language || "en-US";

function voiceFor(tag: string): SpeechSynthesisVoice | null {
  const all = speechSynthesis.getVoices(), want = tag.toLowerCase(), base = want.split("-")[0];
  const tagOf = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace("_", "-");
  const fit = [...all.filter((v) => tagOf(v) === want), ...all.filter((v) => tagOf(v) !== want && tagOf(v).split("-")[0] === base)];
  return fit.find((v) => /natural|neural|google/i.test(v.name)) ?? fit[0] ?? null;
}

const SENTENCE_END = /[.!?…]["')\]*_]*\s+|\n/g;

export function lastBreak(text: string): number {
  let end = 0;
  for (const m of text.matchAll(SENTENCE_END)) end = m.index + m[0].length;
  return end;
}

export function spoken(markdown: string, fence = { open: false }): string {
  const lines: string[] = [];
  for (const raw of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence.open = !fence.open;
      continue;
    }
    if (fence.open || /^\s*\|/.test(raw) || /^\s*([-*_])\1{2,}\s*$/.test(raw)) continue;
    const line = raw
      .replace(/^\s*#{1,6}\s+/, "")
      .replace(/^\s*>\s?/, "")
      .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/<[^>]+>/g, "")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/(?:[\w.~-]+\/){2,}([\w.-]+)/g, "$1")
      .replace(/\*\*|__/g, "")
      .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?![\w*])/g, "$1$2")
      .trim();
    if (line) lines.push(/[.!?:;,…]$/.test(line) ? line : `${line}.`);
  }
  return lines.join(" ");
}

const keyOf = (b: Block) => `${b.msg}:${b.index}`;

class Voice {
  session: LiveSession | null = null;
  muted = false;
  heard = "";
  speaking = false;
  hush = false;
  sending = false;
  private said = "";
  private rec: Recognition | null = null;
  private pause = 0;
  private failing = 0;
  private watch = 0;
  private stops: IReactionDisposer[] = [];
  private streamed = new Map<string, Streamed>();
  private done = new Set<string>();
  private queued: SpeechSynthesisUtterance[] = [];

  constructor() {
    makeObservable<Voice, "heardNow">(this, {
      session: observableRef, muted: observable, heard: observable, speaking: observable, hush: observable, sending: observable,
      busy: computed, phase: computed, shouldListen: computed, start: action, stop: action, tap: action, heardNow: action,
    });
    if (canTalk) speechSynthesis.getVoices();
  }

  get busy() {
    const s = this.session;
    return Boolean(s && (s.working || s.pending.some((p) => !p.lost)));
  }

  get phase(): Phase {
    if (this.speaking) return "speaking";
    if ((this.busy || this.sending) && !this.hush) return "working";
    return this.muted ? "muted" : "listening";
  }

  get shouldListen() {
    return Boolean(this.session) && !this.muted && !this.speaking && !this.sending && (!this.busy || this.hush);
  }

  start(s: LiveSession) {
    this.stop();
    this.session = s;
    this.muted = false;
    this.hush = false;
    for (const item of s.items) this.done.add(item.key);
    for (const b of s.partial) if (b.kind === "text") this.streamed.set(keyOf(b), { seen: b.text, fence: { open: false } });
    speechSynthesis.cancel();
    this.stops = [
      reaction(() => s.partial.map((b) => (b.kind === "text" ? b.text.length : 0)).join(), () => this.stream()),
      reaction(() => s.items, () => this.arrive()),
      reaction(() => this.busy, (busy) => {
        if (busy) return;
        runInAction(() => (this.hush = false));
        this.streamed.clear();
      }),
      autorun(() => this.listen(this.shouldListen)),
    ];
  }

  stop() {
    for (const d of this.stops) d();
    this.stops = [];
    this.listen(false);
    clearTimeout(this.pause);
    clearInterval(this.watch);
    if (canTalk) speechSynthesis.cancel();
    this.queued = [];
    this.session = null;
    this.heard = "";
    this.said = "";
    this.speaking = false;
    this.sending = false;
    this.streamed.clear();
    this.done.clear();
  }

  tap() {
    if (this.phase === "speaking" || this.phase === "working") {
      this.hush = true;
      speechSynthesis.cancel();
      this.queued = [];
      this.speaking = false;
      this.muted = false;
      return;
    }
    this.muted = !this.muted;
  }

  private stream() {
    const s = this.session;
    if (!s) return;
    for (const b of s.partial) {
      if (b.kind !== "text") continue;
      let st = this.streamed.get(keyOf(b));
      if (!st) this.streamed.set(keyOf(b), (st = { seen: "", fence: { open: false } }));
      const rest = b.text.slice(st.seen.length), end = lastBreak(rest);
      if (!end) continue;
      st.seen += rest.slice(0, end);
      this.say(spoken(rest.slice(0, end), st.fence));
    }
  }

  private arrive() {
    const s = this.session;
    if (!s) return;
    for (const item of s.items) {
      if (this.done.has(item.key)) continue;
      this.done.add(item.key);
      if (item.t !== "text" || !item.text) continue;
      let from = 0, fence = { open: false };
      for (const [key, st] of this.streamed) {
        const seen = st.seen.trimStart();
        if (!item.msg || !key.startsWith(`${item.msg}:`) || !item.text.startsWith(seen) || seen.length < from) continue;
        from = seen.length;
        fence = st.fence;
        this.streamed.delete(key);
      }
      this.say(spoken(item.text.slice(from), fence));
    }
  }

  private say(text: string) {
    if (!text || this.hush || !/[\p{L}\p{N}]/u.test(text)) return;
    const u = new SpeechSynthesisUtterance(text), tag = lang(), voice = voiceFor(tag);
    u.lang = voice?.lang ?? tag;
    if (voice) u.voice = voice;
    u.rate = 1.1;
    this.queued.push(u);
    speechSynthesis.speak(u);
    runInAction(() => (this.speaking = true));
    clearInterval(this.watch);
    this.watch = window.setInterval(() => {
      if (speechSynthesis.speaking || speechSynthesis.pending) return;
      clearInterval(this.watch);
      this.queued = [];
      runInAction(() => (this.speaking = false));
    }, 250);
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
    r.lang = lang();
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
