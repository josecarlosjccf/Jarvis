export function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToInt16Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export class AudioIO {
  constructor({ onMicChunk, onSpeakingStateChange }) {
    this.onMicChunk = onMicChunk;
    this.onSpeakingStateChange = onSpeakingStateChange;

    this.micStream = null;
    this.captureCtx = null;
    this.micAnalyser = null;
    this.workletNode = null;

    this.playbackCtx = null;
    this.analyserNode = null;
    this.nextPlayTime = 0;
    this.activeSources = new Set();

    this.micLevel = 0;
    this.isFallbackSpeaking = false;
    this.selectedTtsVoice = null;
    this.voiceGender = null; // 'male' | 'female' — preferência do seletor Charon/Aoede
    this.ttsRate = 1.04;
    this.ttsVolume = 1.0;
    this.ttsVoiceUri = '';
    this.freqScratch = new Uint8Array(64);

    // Portão de ruído adaptativo: só envia áudio ao servidor quando há voz.
    // O limiar segue o piso de ruído ambiente (ventilador, teclado) — evita
    // transcrição alucinada de silêncio/ruído sem bloquear fala baixa.
    this.micNoiseFloor = 0.002;    // estimativa do ruído de fundo (RMS)
    this.micGateHangover = 0;      // chunks de cauda após a fala (32ms cada)
    this.micGateHoldover = 9;      // ~290ms de cauda para não cortar palavras
    this.micPreBuffer = [];        // ~320ms de áudio pré-fala (início da frase)
    this.micPreBufferMax = 10;

    if ('speechSynthesis' in window) {
      this.#selectPreferredPtBrVoice();
      window.speechSynthesis.onvoiceschanged = () => this.#selectPreferredPtBrVoice();
    }
  }

  /** Preferência de gênero da voz (Charon=male, Aoede=female) — aplica já na próxima fala. */
  setVoiceGender(gender) {
    this.voiceGender = gender === 'female' ? 'female' : gender === 'male' ? 'male' : null;
    this.selectedTtsVoice = null;
    this.#selectPreferredPtBrVoice();
  }

  #selectPreferredPtBrVoice() {
    if (!('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;
    const ptVoices = voices.filter((v) => /pt[-_]BR/i.test(v.lang));
    if (this.ttsVoiceUri) {
      const chosen = ptVoices.find((v) => v.voiceURI === this.ttsVoiceUri);
      if (chosen) {
        this.selectedTtsVoice = chosen;
        return chosen;
      }
    }
    if (this.selectedTtsVoice) return this.selectedTtsVoice;

    const FEMALE_RE = /maria|luciana|fernanda|joana|ana|female|feminina|woman|helena|francisca|leticia|beatriz/i;
    const MALE_RE = /daniel|felipe|ricardo|thiago|joao|joão|antonio|antônio|homem|male|paulo|william|george/i;

    let pick = null;
    if (this.voiceGender === 'female') {
      pick = ptVoices.find((v) => FEMALE_RE.test(v.name)) ||
        ptVoices.find((v) => !MALE_RE.test(v.name));
    } else if (this.voiceGender === 'male') {
      pick = ptVoices.find((v) => MALE_RE.test(v.name) && !FEMALE_RE.test(v.name)) ||
        ptVoices.find((v) => MALE_RE.test(v.name));
    }
    if (!pick) {
      pick = ptVoices.find((v) =>
        /antonio|daniel|felipe|ricardo|thiago|male|homem/i.test(v.name)
      );
    }
    this.selectedTtsVoice = pick || ptVoices[0] || null;
    return this.selectedTtsVoice;
  }

  getPtBrVoices() {
    if (!('speechSynthesis' in window)) return [];
    return window.speechSynthesis.getVoices().filter((v) => /pt[-_]BR/i.test(v.lang));
  }

  setVoiceConfig({ voiceURI, rate, volume } = {}) {
    if (typeof voiceURI === 'string') {
      this.ttsVoiceUri = voiceURI;
      this.selectedTtsVoice = null;
      this.#selectPreferredPtBrVoice();
    }
    if (Number.isFinite(Number(rate))) {
      this.ttsRate = Math.max(0.8, Math.min(1.5, Number(rate)));
    }
    if (Number.isFinite(Number(volume))) {
      this.ttsVolume = Math.max(0, Math.min(1, Number(volume)));
    }
  }

  ensurePlaybackContext() {
    if (!this.playbackCtx) {
      this.playbackCtx = new (window.AudioContext || window.webkitAudioContext)({
        sampleRate: 24000
      });
      this.analyserNode = this.playbackCtx.createAnalyser();
      this.analyserNode.fftSize = 128;
      this.analyserNode.smoothingTimeConstant = 0.72;
      this.analyserNode.connect(this.playbackCtx.destination);
    }
    if (this.playbackCtx.state === 'suspended') {
      this.playbackCtx.resume();
    }
  }

  async startCapture() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error(
        'Microfone indisponível neste endereço. No PC, acesse via http://localhost:3000'
      );
    }

    this.ensurePlaybackContext();
    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1
      }
    });

    // AudioContext nativo em 16kHz: o navegador faz o resample com filtro
    // anti-aliasing de alta qualidade (muito melhor que decimação manual).
    this.captureCtx = new (window.AudioContext || window.webkitAudioContext)({
      sampleRate: 16000,
      latencyHint: 'interactive'
    });
    await this.captureCtx.resume();
    await this.captureCtx.audioWorklet.addModule('/js/audio/pcm-capture-worklet.js');

    const source = this.captureCtx.createMediaStreamSource(this.micStream);
    // Ganho leve (~+3dB) para captura em volume normal sem precisar falar alto.
    // O pipeline float32 + AGC absorve picos; o worklet clampa no Int16.
    this.micGain = this.captureCtx.createGain();
    this.micGain.gain.value = 1.4;

    this.micAnalyser = this.captureCtx.createAnalyser();
    this.micAnalyser.fftSize = 128;
    this.micAnalyser.smoothingTimeConstant = 0.72;

    this.workletNode = new AudioWorkletNode(this.captureCtx, 'pcm-capture-processor');
    this.workletNode.port.onmessage = (event) => {
      const { pcmBuffer, rms } = event.data;
      this.micLevel = Math.min(1, rms * 6.0);

      // Noise gate permissivo: limiar baixo — a fala passa sempre, só
      // silêncio/ruído estável prolongado é bloqueado.
      const threshold = Math.max(0.0025, Math.min(0.015, this.micNoiseFloor * 2));
      const voiceActive = rms >= threshold;
      const speechJustStarted = voiceActive && this.micGateHangover === 0;
      if (!voiceActive) {
        // chunk de ruído/silêncio: atualiza o piso de ruído devagar
        this.micNoiseFloor = this.micNoiseFloor * 0.97 + rms * 0.03;
      } else if (this.micGateHangover === 0) {
        // ataque de fala: não deixa o piso subir com a própria voz
        this.micNoiseFloor = Math.max(0.0015, this.micNoiseFloor * 0.995);
      }
      if (voiceActive) {
        this.micGateHangover = this.micGateHoldover;
      } else if (this.micGateHangover > 0) {
        this.micGateHangover--;
      }
      const gated = voiceActive || this.micGateHangover > 0;
      if (gated && this.onMicChunk) {
        // Pré-buffer: ao detectar início de fala, envia o áudio retido (~320ms)
        // para o VAD do servidor ter contexto e não cortar o começo da frase.
        if (speechJustStarted && this.micPreBuffer.length > 0) {
          for (const buf of this.micPreBuffer) this.onMicChunk(buf);
          this.micPreBuffer.length = 0;
        }
        this.onMicChunk(pcmBuffer);
      } else if (!gated) {
        this.micPreBuffer.push(pcmBuffer);
        if (this.micPreBuffer.length > this.micPreBufferMax) {
          this.micPreBuffer.shift();
        }
      }
    };

    source.connect(this.micAnalyser);
    source.connect(this.micGain);
    this.micGain.connect(this.workletNode);
  }

  stopCapture() {
    this.micLevel = 0;
    this.micGateHangover = 0;
    this.micPreBuffer.length = 0;
    this.micAnalyser = null;
    this.stopAllPlayback();

    if (this.workletNode) {
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.micGain) {
      this.micGain.disconnect();
      this.micGain = null;
    }
    if (this.captureCtx) {
      this.captureCtx.close();
      this.captureCtx = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
  }

  playPcm24kChunk(base64Data) {
    this.ensurePlaybackContext();
    const int16 = base64ToInt16Array(base64Data);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768;
    }

    const audioBuffer = this.playbackCtx.createBuffer(1, float32.length, 24000);
    audioBuffer.getChannelData(0).set(float32);

    const source = this.playbackCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.analyserNode);

    const now = this.playbackCtx.currentTime;
    if (this.nextPlayTime < now) {
      this.nextPlayTime = now + 0.004;
    }
    source.start(this.nextPlayTime);
    this.nextPlayTime += audioBuffer.duration;

    this.activeSources.add(source);
    if (this.onSpeakingStateChange) this.onSpeakingStateChange(true);

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0 && this.onSpeakingStateChange) {
        this.onSpeakingStateChange(false);
      }
    };
  }

  speakWithUnifiedTts(text) {
    if (!('speechSynthesis' in window) || !text) return;
    window.speechSynthesis.cancel();

    // Evita que o TTS soletre siglas/nome: "J.A.R.V.I.S." -> "Járvis".
    const spoken = String(text)
      .replace(/J\.?\s*A\.?\s*R\.?\s*V\.?\s*I\.?\s*S\.?/gi, 'Járvis')
      .replace(/\bJARVIS\b/gi, 'Járvis');
    const utterance = new SpeechSynthesisUtterance(spoken);
    utterance.lang = 'pt-BR';
    utterance.pitch = 0.92;
    utterance.rate = this.ttsRate;
    utterance.volume = this.ttsVolume;
    if (!this.selectedTtsVoice) this.#selectPreferredPtBrVoice();
    if (this.selectedTtsVoice) utterance.voice = this.selectedTtsVoice;

    utterance.onstart = () => {
      this.isFallbackSpeaking = true;
      if (this.onSpeakingStateChange) this.onSpeakingStateChange(true);
    };

    utterance.onend = () => {
      this.isFallbackSpeaking = false;
      if (this.onSpeakingStateChange) this.onSpeakingStateChange(false);
    };

    utterance.onerror = () => {
      this.isFallbackSpeaking = false;
      if (this.onSpeakingStateChange) this.onSpeakingStateChange(false);
    };

    window.speechSynthesis.speak(utterance);
  }

  stopAllPlayback() {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // ignore already stopped
      }
    }
    this.activeSources.clear();
    this.nextPlayTime = this.playbackCtx ? this.playbackCtx.currentTime : 0;

    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.isFallbackSpeaking = false;
  }

  getOutputEnergy() {
    if (this.analyserNode && this.activeSources.size > 0) {
      this.analyserNode.getByteFrequencyData(this.freqScratch);
      let sum = 0;
      for (let i = 0; i < this.freqScratch.length; i++) sum += this.freqScratch[i];
      return Math.min(1, sum / (this.freqScratch.length * 120));
    }
    if (this.isFallbackSpeaking) {
      return 0.4 + Math.abs(Math.sin(performance.now() * 0.011)) * 0.35;
    }
    return 0;
  }

  /**
   * Returns normalized [0..1] frequency bins for the active audio direction
   * (J.A.R.V.I.S. output if speaking, otherwise user microphone if capturing).
   */
  getActiveSpectrum(binCount = 36) {
    const out = new Float32Array(binCount);

    if (this.analyserNode && this.activeSources.size > 0) {
      this.analyserNode.getByteFrequencyData(this.freqScratch);
      for (let i = 0; i < binCount; i++) {
        out[i] = (this.freqScratch[i] || 0) / 255;
      }
      return out;
    }

    if (this.isFallbackSpeaking) {
      const t = performance.now() * 0.008;
      for (let i = 0; i < binCount; i++) {
        const env = Math.sin((i / binCount) * Math.PI);
        out[i] = env * (0.28 + 0.38 * Math.abs(Math.sin(t + i * 0.42)));
      }
      return out;
    }

    if (this.micAnalyser) {
      this.micAnalyser.getByteFrequencyData(this.freqScratch);
      for (let i = 0; i < binCount; i++) {
        out[i] = (this.freqScratch[i] || 0) / 255;
      }
      return out;
    }

    return out;
  }

  /** Som suave de alerta (timer concluído) — dois tons senoidais ascendentes. */
  playChime() {
    this.ensurePlaybackContext();
    const ctx = this.playbackCtx;
    const now = ctx.currentTime;

    const notes = [
      { freq: 659.25, start: 0, dur: 0.35 },   // Mi5
      { freq: 987.77, start: 0.18, dur: 0.55 }  // Si5
    ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = n.freq;
      const t0 = now + n.start;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + n.dur + 0.05);
    }
  }

  isOutputActive() {
    return this.activeSources.size > 0 || this.isFallbackSpeaking;
  }
}
