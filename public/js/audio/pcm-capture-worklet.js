/**
 * AudioWorkletProcessor: empacota áudio float32 (já em 16kHz, pois o
 * AudioContext de captura é criado com sampleRate: 16000) em chunks
 * Int16 PCM mono de 20ms, prontos para o Gemini Live / Whisper.
 */
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunkSamples = 512; // 32ms @ 16kHz — menos overhead de WS, resposta imediata
    this.buffer = new Int16Array(this.chunkSamples);
    this.writeIndex = 0;
    this.sumSq = 0;
    this.sampleCount = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) {
      return true;
    }

    const channel = input[0];
    for (let i = 0; i < channel.length; i++) {
      const v = channel[i];
      this.sumSq += v * v;
      this.sampleCount++;

      const clamped = v < -1 ? -1 : v > 1 ? 1 : v;
      this.buffer[this.writeIndex++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

      if (this.writeIndex >= this.chunkSamples) {
        const out = this.buffer;
        const rms = this.sampleCount > 0 ? Math.sqrt(this.sumSq / this.sampleCount) : 0;
        this.port.postMessage({ pcmBuffer: out.buffer, rms }, [out.buffer]);
        this.buffer = new Int16Array(this.chunkSamples);
        this.writeIndex = 0;
        this.sumSq = 0;
        this.sampleCount = 0;
      }
    }

    return true;
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
