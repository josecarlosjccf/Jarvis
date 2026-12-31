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
    this.freqScratch = new Uint8Array(64);

    // Portão de ruído adaptativo: só envia áudio ao servidor quando há voz.
    // O limiar segue o piso de ruído ambiente (ventilador, teclado) — evita
    // transcrição alucinada de silêncio/ruído sem bloquear fala baixa.
    // No celular (mic externo, ambiente aberto) o portão é bem mais rigoroso:
    // limiar mais alto, piso de ruído sobe mais rápido e ganho menor p/ não
    // amplificar ruído distante — foca na voz próxima ao microfone.
    this.isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(
      navigator.userAgent || ''
    );
    this.micNoiseFloor = 0.002;    // estimativa do ruído de fundo (RMS)
    this.micGateHangover = 0;      // chunks de cauda após a fala (32ms cada)
    this.micGateHoldover = this.isMobile ? 6 : 9; // ~190ms cauda no celular
    this.micPreBuffer = [];        // ~320ms de áudio pré-fala (início da frase)
    this.micPreBufferMax = 10;
    // Parâmetros do portão por plataforma
    this.gateFloorMul = this.isMobile ? 3.0 : 2.0;
    this.gateMin = this.isMobile ? 0.006 : 0.0025;
    this.gateMax = this.isMobile ? 0.03 : 0.015;
    this.floorAttack = this.isMobile ? 0.08 : 0.03; // piso sobe rápido no mobile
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
        'Microfone bloqueado: exige contexto seguro. No PC use http://localhost:3000; ' +
        'no celular use https://IP-DO-PC:3443 e aceite o aviso do certificado.'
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
    // Celular: ganho menor — AGC+navegador já amplificam; ganho extra só
    // inflaria o ruído ambiente junto com a voz.
    this.micGain.gain.value = this.isMobile ? 1.1 : 1.4;

    this.micAnalyser = this.captureCtx.createAnalyser();
    this.micAnalyser.fftSize = 128;
    this.micAnalyser.smoothingTimeConstant = 0.72;

    this.workletNode = new AudioWorkletNode(this.captureCtx, 'pcm-capture-processor');
    this.workletNode.port.onmessage = (event) => {
      const { pcmBuffer, rms } = event.data;
      this.micLevel = Math.min(1, rms * 6.0);

      // Noise gate: limiar segue o piso de ruído ambiente. No celular o
      // piso sobe mais rápido (ataque) para ruído contínuo abrir o portão,
      // e o limiar mínimo/máximo é mais alto — ignora conversas e barulho
      // distantes, deixando passar só a voz próxima ao microfone.
      const threshold = Math.max(this.gateMin, Math.min(this.gateMax, this.micNoiseFloor * this.gateFloorMul));
      const voiceActive = rms >= threshold;
      const speechJustStarted = voiceActive && this.micGateHangover === 0;
      if (!voiceActive) {
        // chunk de ruído/silêncio: atualiza o piso de ruído.
        // Mobile usa ataque maior -> ambiente barulhento sobe o piso rápido
        // e o limiar acompanha, bloqueando ruído que se torna "novo normal".
        this.micNoiseFloor = this.micNoiseFloor * (1 - this.floorAttack) + rms * this.floorAttack;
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
  }

  getOutputEnergy() {
    if (this.analyserNode && this.activeSources.size > 0) {
      this.analyserNode.getByteFrequencyData(this.freqScratch);
      let sum = 0;
      for (let i = 0; i < this.freqScratch.length; i++) sum += this.freqScratch[i];
      return Math.min(1, sum / (this.freqScratch.length * 120));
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
    return this.activeSources.size > 0;
  }
}
