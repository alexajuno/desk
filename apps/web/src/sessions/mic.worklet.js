const CHUNK = 1600;

class Mic extends AudioWorkletProcessor {
  held = new Int16Array(CHUNK);
  size = 0;

  process([input]) {
    for (const sample of input[0] ?? []) {
      this.held[this.size++] = Math.max(-1, Math.min(1, sample)) * 32767;
      if (this.size < CHUNK) continue;
      this.port.postMessage(this.held.buffer, [this.held.buffer]);
      this.held = new Int16Array(CHUNK);
      this.size = 0;
    }
    return true;
  }
}

registerProcessor("mic", Mic);
