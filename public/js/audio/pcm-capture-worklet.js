/**
 * Low-latency AudioWorkletProcessor: downsamples mic audio to 16kHz Int16 PCM mono in 50ms chunks.
 */
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetSampleRate = 16000;
    this.chunkSamples = 320; // 20ms at 16kHz (WebRTC-grade low latency)
    this.buffer = new Int16Array(this.chunkSamples);
    this.writeIndex = 0;
    this.phase = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) {
      return true;
    }

    const channel = input[0];
    const len = channel.length;
    const ratio = sampleRate / this.targetSampleRate;

    let sumSq = 0;
    for (let i = 0; i < len; i++) {
      const v = channel[i];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / len);

    while (this.phase < len) {
      const idx = Math.floor(this.phase);
      const frac = this.phase - idx;
      const s0 = channel[idx];
      const s1 = idx + 1 < len ? channel[idx + 1] : s0;
      const sample = s0 + (s1 - s0) * frac;

      const clamped = sample < -1 ? -1 : sample > 1 ? 1 : sample;
      this.buffer[this.writeIndex++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

      if (this.writeIndex >= this.chunkSamples) {
        const out = this.buffer;
        this.buffer = new Int16Array(this.chunkSamples);
        this.port.postMessage({ pcmBuffer: out.buffer, rms }, [out.buffer]);
        this.writeIndex = 0;
      }

      this.phase += ratio;
    }

    this.phase -= len;
    return true;
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
