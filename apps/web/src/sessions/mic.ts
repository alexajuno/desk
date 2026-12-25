import worklet from "./mic.worklet.js?url&no-inline";

const RATE = 16000;

export const canTalk = Boolean(navigator.mediaDevices?.getUserMedia);

const QUIET = 0.01;
const GAIN = 5;
const CURVE = 0.7;

function level(sound: Int16Array) {
  let sum = 0;
  for (const sample of sound) sum += sample * sample;
  return Math.min(1, Math.max(0, (Math.sqrt(sum / sound.length) / 32767 - QUIET) * GAIN) ** CURVE);
}

export type End = "blocked" | "missing" | "unset" | "failed" | "done";

export function listen(heard: (words: { interim?: string; final?: string }) => void, ended: (end: End, why: string) => void, loud: (level: number) => void): () => void {
  let over = false, stream: MediaStream | undefined, context: AudioContext | undefined, ws: WebSocket | undefined;
  const close = () => {
    over = true;
    stream?.getTracks().forEach((track) => track.stop());
    void context?.close();
    ws?.close();
  };
  const end = (how: End, why = "") => {
    if (over) return;
    close();
    ended(how, why);
  };
  const open = async () => {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
    if (over) return stream.getTracks().forEach((track) => track.stop());
    stream.getTracks().forEach((track) => track.addEventListener("ended", () => end("missing")));
    context = new AudioContext({ sampleRate: RATE });
    await context.audioWorklet.addModule(worklet);
    if (over) return;
    const waiting: ArrayBuffer[] = [];
    const socket = ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/voice`);
    socket.onopen = () => { for (const sound of waiting.splice(0)) socket.send(sound); };
    socket.onmessage = (e) => { if (!over) heard(JSON.parse(e.data)); };
    socket.onclose = (e) => end(e.code === 4004 ? "unset" : e.code === 1000 ? "done" : "failed", e.reason);
    const mic = new AudioWorkletNode(context, "mic", { numberOfOutputs: 0 });
    mic.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
      loud(level(new Int16Array(e.data)));
      if (socket.readyState === WebSocket.OPEN) socket.send(e.data);
      else if (socket.readyState === WebSocket.CONNECTING) waiting.push(e.data);
    };
    context.createMediaStreamSource(stream).connect(mic);
  };
  open().catch((error: Error) =>
    end(error.name === "NotAllowedError" ? "blocked" : error.name === "NotFoundError" || error.name === "NotReadableError" ? "missing" : "failed", error.message));
  return close;
}
