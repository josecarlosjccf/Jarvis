const STATE_META = {
  standby: { label: 'PRONTO', rgb: [0, 245, 255], hex: '#00f5ff' },
  listening: { label: 'OUVINDO', rgb: [0, 255, 157], hex: '#00ff9d' },
  thinking: { label: 'PENSANDO', rgb: [255, 190, 11], hex: '#ffbe0b' },
  searching: { label: 'CONSULTANDO REDE...', rgb: [56, 248, 255], hex: '#38f8ff' },
  speaking: { label: 'FALANDO', rgb: [0, 180, 255], hex: '#00b4ff' }
};

const PLASMA_POINTS = 48;
const TICK_COUNT = 44;
const WAVE_SAMPLES = 48;

// Precomputed trig lookup tables to eliminate per-frame Math.sin/Math.cos overhead
const PLASMA_ANGLES = new Float32Array(PLASMA_POINTS);
const PLASMA_COS = new Float32Array(PLASMA_POINTS);
const PLASMA_SIN = new Float32Array(PLASMA_POINTS);
for (let i = 0; i < PLASMA_POINTS; i++) {
  const a = (i / PLASMA_POINTS) * Math.PI * 2;
  PLASMA_ANGLES[i] = a;
  PLASMA_COS[i] = Math.cos(a);
  PLASMA_SIN[i] = Math.sin(a);
}

const WAVE_ENV = new Float32Array(WAVE_SAMPLES + 1);
for (let i = 0; i <= WAVE_SAMPLES; i++) {
  WAVE_ENV[i] = Math.sin((i / WAVE_SAMPLES) * Math.PI);
}

export class ReactorUI {
  constructor() {
    this.statusText = document.getElementById('statusText');
    this.statusPill = document.getElementById('statusPill');
    this.connDot = document.getElementById('connDot');
    this.reactorWrapper = document.getElementById('reactorWrapper');
    this.reactorStateLabel = document.getElementById('reactorStateLabel');

    this.coreCanvas = document.getElementById('coreCanvas');
    this.coreCtx = this.coreCanvas.getContext('2d', { alpha: true });
    this.waveCanvas = document.getElementById('waveCanvas');
    this.waveCtx = this.waveCanvas.getContext('2d', { alpha: true });

    this.userTranscriptLine = document.getElementById('userTranscriptLine');
    this.userTranscriptText = document.getElementById('userTranscriptText');
    this.jarvisTranscriptLine = document.getElementById('jarvisTranscriptLine');
    this.jarvisTranscriptText = document.getElementById('jarvisTranscriptText');

    this.currentState = 'standby';
    this.currentRgb = [...STATE_META.standby.rgb];
    this.smoothedEnergy = 0;
    this.currentUserTurnText = '';
    this.currentJarvisTurnText = '';
  }

  setConnected(online) {
    this.connDot.classList.toggle('online', online);
  }

  setState(state, customLabel = null) {
    const meta = STATE_META[state] || STATE_META.standby;
    this.currentState = state;
    const label = customLabel || meta.label;

    this.statusText.textContent = label;
    this.reactorStateLabel.textContent = label;
    this.statusPill.dataset.state = state;
    this.reactorWrapper.dataset.state = state;

    document.documentElement.style.setProperty('--active-color', meta.hex);
    document.documentElement.style.setProperty('--active-rgb', meta.rgb.join(', '));
  }

  appendUserTranscript(chunk) {
    this.currentUserTurnText += chunk;
    this.userTranscriptLine.hidden = false;
    this.userTranscriptText.textContent = this.currentUserTurnText.trim();
  }

  appendJarvisTranscript(chunk) {
    this.currentJarvisTurnText += chunk;
    this.jarvisTranscriptLine.hidden = false;
    this.jarvisTranscriptText.textContent = this.currentJarvisTurnText.trim();
  }

  setJarvisSubtitle(text) {
    this.currentJarvisTurnText = text;
    this.jarvisTranscriptLine.hidden = false;
    this.jarvisTranscriptText.textContent = text.trim();
  }

  resetTurnTranscripts() {
    this.currentUserTurnText = '';
    this.currentJarvisTurnText = '';
  }

  #lerpRgb(targetRgb, factor = 0.1) {
    for (let i = 0; i < 3; i++) {
      this.currentRgb[i] += (targetRgb[i] - this.currentRgb[i]) * factor;
    }
    return this.currentRgb.map((v) => Math.round(v));
  }

  #drawLiquidGlassCore(rgb, energy, spectrum, time) {
    const ctx = this.coreCtx;
    const w = this.coreCanvas.width;
    const h = this.coreCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const [r, g, b] = rgb;

    ctx.clearRect(0, 0, w, h);

    const sphereRadius = 96 + Math.sin(time * 1.4) * 2.8 + energy * 24;

    // 1. Intense neon ambient halo
    const halo = ctx.createRadialGradient(cx, cy, sphereRadius * 0.35, cx, cy, sphereRadius * 2.25);
    halo.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${0.46 + energy * 0.34})`);
    halo.addColorStop(0.48, `rgba(${r}, ${g}, ${b}, ${0.15 + energy * 0.16})`);
    halo.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, sphereRadius * 2.25, 0, Math.PI * 2);
    ctx.fill();

    // 2. Translucent 3D glass sphere body
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, sphereRadius, 0, Math.PI * 2);
    ctx.clip();

    const glassBody = ctx.createRadialGradient(
      cx - sphereRadius * 0.28,
      cy - sphereRadius * 0.3,
      sphereRadius * 0.08,
      cx,
      cy,
      sphereRadius * 1.04
    );
    glassBody.addColorStop(0, `rgba(255, 255, 255, ${0.24 + energy * 0.12})`);
    glassBody.addColorStop(0.36, `rgba(${r}, ${g}, ${b}, ${0.2 + energy * 0.2})`);
    glassBody.addColorStop(0.82, 'rgba(3, 12, 30, 0.58)');
    glassBody.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.55)`);
    ctx.fillStyle = glassBody;
    ctx.fillRect(cx - sphereRadius, cy - sphereRadius, sphereRadius * 2, sphereRadius * 2);

    // 3. Internal audio-reactive plasma core using precomputed trig tables
    const innerRadius = sphereRadius * (0.46 + energy * 0.22);
    ctx.beginPath();
    for (let i = 0; i <= PLASMA_POINTS; i++) {
      const idx = i % PLASMA_POINTS;
      const angle = PLASMA_ANGLES[idx];
      const bin = spectrum[idx % spectrum.length] || 0;
      const wave =
        Math.sin(angle * 3 + time * 3.2) * (3 + energy * 10) +
        Math.cos(angle * 5 - time * 2.4) * (2 + energy * 8);
      const rad = innerRadius + wave + bin * 22;
      const x = cx + PLASMA_COS[idx] * rad;
      const y = cy + PLASMA_SIN[idx] * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();

    const plasmaGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, innerRadius + 24);
    plasmaGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    plasmaGrad.addColorStop(0.42, `rgba(${r}, ${g}, ${b}, 0.85)`);
    plasmaGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.04)`);
    ctx.fillStyle = plasmaGrad;
    ctx.fill();

    // 4. Curved 3D specular glass reflection
    ctx.save();
    ctx.translate(cx - sphereRadius * 0.34, cy - sphereRadius * 0.36);
    ctx.rotate(-0.6);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.beginPath();
    ctx.ellipse(0, 0, sphereRadius * 0.4, sphereRadius * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();

    // 5. Crisp neon Fresnel rim + rotating telemetry arc
    ctx.beginPath();
    ctx.arc(cx, cy, sphereRadius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${0.55 + energy * 0.35})`;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, sphereRadius + 7, time * 0.9, time * 0.9 + Math.PI * 0.65);
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.72)`;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, sphereRadius + 7, time * 0.9 + Math.PI, time * 0.9 + Math.PI * 1.65);
    ctx.stroke();

    // 5b. Lightweight orbiting holographic micro-particles
    const pCount = 14;
    for (let i = 0; i < pCount; i++) {
      const pAngle = time * (0.45 + (i % 3) * 0.18) + i * 0.45;
      const pDist = sphereRadius + 22 + (i % 4) * 11 + energy * 16;
      const px = cx + Math.cos(pAngle) * pDist;
      const py = cy + Math.sin(pAngle) * pDist;
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${0.35 + (i % 2) * 0.4})`;
      ctx.beginPath();
      ctx.arc(px, py, 1.5 + (i % 2) * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Radial neon frequency ticks
    const tickBase = sphereRadius + 14;
    const isThinking = this.currentState === 'thinking' || this.currentState === 'searching';
    const rotSpeed = this.currentState === 'searching' ? 1.1 : 0.2;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    for (let i = 0; i < TICK_COUNT; i++) {
      const angle = (i / TICK_COUNT) * Math.PI * 2 + time * rotSpeed;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const bin = spectrum[i % spectrum.length] || 0;
      const thinkBoost = isThinking ? Math.abs(Math.sin(time * 5 + i)) * 10 : 0;
      const len = 3 + bin * 34 + thinkBoost;

      ctx.beginPath();
      ctx.moveTo(cx + cosA * tickBase, cy + sinA * tickBase);
      ctx.lineTo(cx + cosA * (tickBase + len), cy + sinA * (tickBase + len));
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${0.32 + bin * 0.68})`;
      ctx.stroke();
    }
  }

  #drawWaves(rgb, energy, spectrum, time) {
    const ctx = this.waveCtx;
    const w = this.waveCanvas.width;
    const h = this.waveCanvas.height;
    const midY = h * 0.5;
    const [r, g, b] = rgb;

    ctx.clearRect(0, 0, w, h);

    // Fast 2-pass neon glow without expensive shadowBlur
    const passes = [
      { ampScale: 1.0, alpha: 0.25, width: 6.0, phase: 0 },
      { ampScale: 1.0, alpha: 0.95, width: 2.2, phase: 0 },
      { ampScale: 0.62, alpha: 0.48, width: 1.4, phase: 1.5 }
    ];

    for (const pass of passes) {
      ctx.beginPath();
      for (let i = 0; i <= WAVE_SAMPLES; i++) {
        const t = i / WAVE_SAMPLES;
        const x = t * w;
        const bin = spectrum[Math.floor(t * (spectrum.length - 1))] || 0;
        const baseWave = Math.sin(t * 10 + time * 4.5 + pass.phase) * (2.2 + energy * 12);
        const y = midY + (baseWave + bin * 26) * WAVE_ENV[i] * pass.ampScale;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${pass.alpha})`;
      ctx.lineWidth = pass.width;
      ctx.stroke();
    }
  }

  startAnimationLoop(audioIO) {
    const render = () => {
      const time = performance.now() * 0.001;
      const meta = STATE_META[this.currentState] || STATE_META.standby;
      const rgb = this.#lerpRgb(meta.rgb, 0.1);

      const outputEnergy = audioIO.getOutputEnergy();
      const targetEnergy = audioIO.isOutputActive() ? outputEnergy : audioIO.micLevel;
      this.smoothedEnergy += (targetEnergy - this.smoothedEnergy) * 0.25;

      document.documentElement.style.setProperty(
        '--speak-energy',
        (audioIO.isOutputActive() ? this.smoothedEnergy : 0).toFixed(3)
      );

      const spectrum = audioIO.getActiveSpectrum(36);
      this.#drawLiquidGlassCore(rgb, this.smoothedEnergy, spectrum, time);
      this.#drawWaves(rgb, this.smoothedEnergy, spectrum, time);

      requestAnimationFrame(render);
    };

    requestAnimationFrame(render);
  }
}
