const STATE_META = {
  standby: { label: 'PRONTO', rgb: [167, 139, 250], hex: '#a78bfa' },
  listening: { label: 'OUVINDO', rgb: [52, 211, 153], hex: '#34d399' },
  thinking: { label: 'PENSANDO', rgb: [251, 191, 36], hex: '#fbbf24' },
  searching: { label: 'CONSULTANDO REDE...', rgb: [34, 211, 238], hex: '#22d3ee' },
  speaking: { label: 'FALANDO', rgb: [244, 114, 182], hex: '#f472b6' }
};

const WAVE_SAMPLES = 48;
const TAU = Math.PI * 2;

const WAVE_ENV = new Float32Array(WAVE_SAMPLES + 1);
for (let i = 0; i <= WAVE_SAMPLES; i++) {
  WAVE_ENV[i] = Math.sin((i / WAVE_SAMPLES) * Math.PI);
}

/* ------------------------------------------------------------------ */
/* Geometria 3D — anéis giroscópicos + malha toroidal de partículas     */
/* ------------------------------------------------------------------ */

/** Projeta ponto 3D [x,y,z] para 2D com perspectiva fraca. */
function projectPoint(p, cx, cy, scale) {
  const persp = 1 / (1 + p[2] * 0.30);
  return {
    x: cx + p[0] * persp * scale,
    y: cy + p[1] * persp * scale,
    depth: p[2],
    persp
  };
}

/** Rotação euler (X depois Y) de um ponto 3D. */
function rotatePoint(v, cosX, sinX, cosY, sinY) {
  const y1 = v[1] * cosX - v[2] * sinX;
  const z1 = v[1] * sinX + v[2] * cosX;
  const x2 = v[0] * cosY + z1 * sinY;
  const z2 = -v[0] * sinY + z1 * cosY;
  return [x2, y1, z2];
}

/**
 * Pontos de um anel circular no plano XY, girando (spin) e inclinado
 * (tiltX/tiltY) — base dos anéis giroscópicos.
 */
function ringPoints(radius, spin, tiltX, tiltY, segs = 96) {
  const cosX = Math.cos(tiltX);
  const sinX = Math.sin(tiltX);
  const cosY = Math.cos(tiltY);
  const sinY = Math.sin(tiltY);
  const pts = new Array(segs);
  for (let i = 0; i < segs; i++) {
    const a = spin + (i / segs) * TAU;
    pts[i] = rotatePoint([Math.cos(a) * radius, Math.sin(a) * radius, 0], cosX, sinX, cosY, sinY);
  }
  return pts;
}

/** Desenha um anel 3D segmentado com alpha por profundidade (frente > trás). */
function strokeRing(ctx, pts, cx, cy, scale, rgb, alpha, lineWidth) {
  for (let pass = 0; pass < 2; pass++) {
    ctx.lineWidth = pass === 0 ? lineWidth * 3.4 : lineWidth;
    ctx.lineCap = 'round';
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const pa = projectPoint(a, cx, cy, scale);
      const pb = projectPoint(b, cx, cy, scale);
      const depth = (pa.depth + pb.depth) * 0.5;
      const depthAlpha = 0.30 + 0.70 * ((depth + 1) * 0.5);
      const aPass = pass === 0 ? alpha * 0.10 : alpha * 0.9;
      ctx.strokeStyle = `rgba(${rgb}, ${(aPass * depthAlpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
  }
}

/* Configuração dos 3 anéis giroscópicos (raio relativo, inclinação, velocidade) */
const GYRO_RINGS = [
  { radius: 0.94, tiltX: 0.95, tiltY: 0.42, spin: 0.26, dir: 1, lw: 1.5 },
  { radius: 0.80, tiltX: -0.62, tiltY: 1.25, spin: -0.44, dir: -1, lw: 1.2 },
  { radius: 1.02, tiltX: 1.38, tiltY: -0.55, spin: 0.17, dir: 1, lw: 1.0 }
];

/* Malha toroidal: partículas distribuídas por ângulo áureo */
const TORUS_COUNT = 120;
const TORUS_PARTICLES = new Float32Array(TORUS_COUNT * 4); // u0, v0, sizeMul, phase
for (let i = 0; i < TORUS_COUNT; i++) {
  TORUS_PARTICLES[i * 4 + 0] = i * 2.399963;      // ângulo áureo (u)
  TORUS_PARTICLES[i * 4 + 1] = (i % 24) * 0.62;   // fileira (v)
  TORUS_PARTICLES[i * 4 + 2] = 0.7 + (i % 5) * 0.18;
  TORUS_PARTICLES[i * 4 + 3] = i * 1.71;
}

/** Parâmetros de animação por estado do núcleo. */
const STATE_FX = {
  standby:   { speed: 0.35, energyGain: 0.5, wobble: 0.015, vibrato: 0, radar: false },
  listening: { speed: 0.85, energyGain: 1.5, wobble: 0.22, vibrato: 0, radar: false },
  thinking:  { speed: 2.4,  energyGain: 0.8, wobble: 0.10, vibrato: 0, radar: false },
  searching: { speed: 1.15, energyGain: 0.9, wobble: 0.12, vibrato: 0, radar: true },
  speaking:  { speed: 1.25, energyGain: 2.1, wobble: 0.34, vibrato: 1, radar: false }
};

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

    this.transcriptFeed = document.getElementById('transcriptFeed');

    this.currentState = 'standby';
    this.currentRgb = [...STATE_META.standby.rgb];
    this.smoothedEnergy = 0;
    this.currentUserTurnText = '';
    this.currentJarvisTurnText = '';
    this.userLineEl = null;
    this.userTextEl = null;
    this.jarvisLineEl = null;
    this.jarvisTextEl = null;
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

  /**
   * Duas linhas fixas de legenda: VOCÊ (em cima) e J.A.R.V.I.S. (embaixo).
   * Cada fala nova substitui o texto da sua linha; as linhas nunca são
   * removidas — sempre exibem a última fala de cada um.
   */
  #ensureLine(role) {
    const isUser = role === 'user';
    const lineEl = isUser ? this.userLineEl : this.jarvisLineEl;
    if (lineEl) return lineEl.querySelector('.text');

    const line = document.createElement('div');
    line.className = `subtitle-line ${isUser ? 'user-line' : 'jarvis-line'}`;
    line.innerHTML = `<span class="tag">${isUser ? 'VOCÊ' : 'J.A.R.V.I.S.'}</span><span class="text"></span>`;

    if (isUser) {
      // A linha do usuário fica sempre acima da do J.A.R.V.I.S.
      this.transcriptFeed.insertBefore(line, this.jarvisLineEl);
      this.userLineEl = line;
      this.userTextEl = line.querySelector('.text');
      return this.userTextEl;
    }

    this.transcriptFeed.appendChild(line);
    this.jarvisLineEl = line;
    this.jarvisTextEl = line.querySelector('.text');
    return this.jarvisTextEl;
  }

  appendUserTranscript(chunk) {
    this.currentUserTurnText += chunk;
    const el = this.#ensureLine('user');
    el.textContent = this.currentUserTurnText.trim();
  }

  appendJarvisTranscript(chunk) {
    this.currentJarvisTurnText += chunk;
    const el = this.#ensureLine('jarvis');
    el.textContent = this.currentJarvisTurnText.trim();
  }

  setJarvisSubtitle(text) {
    this.currentJarvisTurnText = text;
    const el = this.#ensureLine('jarvis');
    el.textContent = text.trim();
  }

  resetTurnTranscripts() {
    this.currentUserTurnText = '';
    this.currentJarvisTurnText = '';
    // As linhas permanecem visíveis com a última fala de cada um.
  }

  #lerpRgb(targetRgb, factor = 0.1) {
    for (let i = 0; i < 3; i++) {
      this.currentRgb[i] += (targetRgb[i] - this.currentRgb[i]) * factor;
    }
    return this.currentRgb.map((v) => Math.round(v));
  }

  /** Núcleo 3D: anéis giroscópicos + malha toroidal reativa ao áudio. */
  #drawCore(rgb, energy, spectrum, time) {
    const ctx = this.coreCtx;
    const w = this.coreCanvas.width;
    const h = this.coreCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const [r, g, b] = rgb;
    const fx = STATE_FX[this.currentState] || STATE_FX.standby;
    const speed = fx.speed * (1 + energy * 0.8);
    const scale = 150; // raio base em pixels do canvas

    ctx.clearRect(0, 0, w, h);

    /* 1. Halo ambiente neon */
    const haloRadius = 185 + Math.sin(time * 0.9) * 8 + energy * fx.energyGain * 34;
    const halo = ctx.createRadialGradient(cx, cy, 20, cx, cy, haloRadius);
    halo.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${0.16 + energy * 0.20})`);
    halo.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, ${0.06 + energy * 0.07})`);
    halo.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, haloRadius, 0, TAU);
    ctx.fill();

    /* 2. Anéis giroscópicos (3 anéis inclinação/rotação próprias) */
    const wobble = fx.wobble * Math.sin(time * 2.1);
    for (let ri = 0; ri < GYRO_RINGS.length; ri++) {
      const ring = GYRO_RINGS[ri];
      const spin = time * ring.spin * ring.dir * speed + ri * 1.9;
      const tiltX = ring.tiltX + wobble * (ri % 2 === 0 ? 1 : -1);
      const tiltY = ring.tiltY + wobble * 0.6;
      const radius = ring.radius * scale * (1 + energy * 0.06 * fx.energyGain);
      const pts = ringPoints(radius, spin, tiltX, tiltY, 96);
      const alpha = ri === 0 ? 0.75 : ri === 1 ? 0.55 : 0.38;
      strokeRing(ctx, pts, cx, cy, 1, rgb, alpha, ring.lw);
    }

    /* 3. Malha toroidal de partículas reativa ao áudio */
    const torusMajor = scale * 0.60 * (1 + energy * 0.10 * fx.energyGain);
    const torusMinorBase = scale * 0.17;
    const torusTiltX = 0.55 + wobble * 0.8;
    const torusTiltY = -0.38 + wobble * 0.5;
    const cosTX = Math.cos(torusTiltX);
    const sinTX = Math.sin(torusTiltX);
    const cosTY = Math.cos(torusTiltY);
    const sinTY = Math.sin(torusTiltY);
    const spinU = time * 0.55 * speed;
    const spinV = time * 0.9 * speed * (fx.vibrato ? 1.6 : 1);

    // Pré-calcula posições projetadas para a malha (linhas entre vizinhos)
    const proj = new Array(TORUS_COUNT);
    for (let i = 0; i < TORUS_COUNT; i++) {
      const o = i * 4;
      const u = TORUS_PARTICLES[o] + spinU;
      const v = TORUS_PARTICLES[o + 1] + spinV;
      const bin = spectrum[i % spectrum.length] || 0;
      const react = (this.currentState === 'listening' || this.currentState === 'speaking')
        ? 1 + bin * 1.1 + energy * 0.5
        : 1 + bin * 0.35;
      const minorR = torusMinorBase * react;
      const wob = fx.wobble * Math.sin(time * 6 + TORUS_PARTICLES[o + 3]) * energy;
      const px = (torusMajor + Math.cos(v) * (minorR + wob)) * Math.cos(u);
      const py = Math.sin(v) * (minorR + wob);
      const pz = (torusMajor + Math.cos(v) * (minorR + wob)) * Math.sin(u);
      proj[i] = projectPoint(rotatePoint([px, py, pz], cosTX, sinTX, cosTY, sinTY), cx, cy, 1);
    }

    // Malha: linhas tênues ligando partículas vizinhas na espiral
    ctx.lineWidth = 0.7;
    for (let i = 0; i < TORUS_COUNT - 1; i++) {
      const pa = proj[i];
      const pb = proj[i + 1];
      const depth = (pa.depth + pb.depth) * 0.5;
      const depthAlpha = 0.25 + 0.75 * ((depth + 1) * 0.5);
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(0.05 + energy * 0.10) * depthAlpha})`;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }

    // Partículas: glow difuso + núcleo nítido
    for (let i = 0; i < TORUS_COUNT; i++) {
      const p = proj[i];
      const sizeMul = TORUS_PARTICLES[i * 4 + 2];
      const depthAlpha = 0.35 + 0.65 * ((p.depth + 1) * 0.5);
      const size = (1.1 + energy * 2.2) * sizeMul * p.persp;
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(0.5 * depthAlpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, size * 2.6, 0, TAU);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.75 * depthAlpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, size, 0, TAU);
      ctx.fill();
    }

    /* 4. Varredura de radar no estado "consultando" */
    if (fx.radar) {
      const sweepSpeed = time * 2.6;
      const radarR = scale * 1.12;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(sweepSpeed);
      for (let s = 0; s < 26; s++) {
        const a0 = (s / 26) * TAU * 0.22;
        const a1 = ((s + 1) / 26) * TAU * 0.22;
        const alpha = (1 - s / 26) * 0.5;
        ctx.beginPath();
        ctx.arc(0, 0, radarR, a0, a1);
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 3.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    /* 5. Núcleo central pulsante + mini anel contra-rotativo */
    const corePulse = 4 + energy * fx.energyGain * 10 + Math.sin(time * (2.6 + fx.speed)) * (1.5 + energy * 3);
    const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, corePulse * 2.6);
    coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    coreGrad.addColorStop(0.4, `rgba(${r}, ${g}, ${b}, 0.8)`);
    coreGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, corePulse * 2.6, 0, TAU);
    ctx.fill();

    const miniR = 26 + energy * 8 + Math.sin(time * 1.7) * 2;
    const miniPts = ringPoints(miniR, -time * 1.4 * speed, 1.2, 0.3, 48);
    strokeRing(ctx, miniPts, cx, cy, 1, [255, 255, 255], 0.35 + energy * 0.3, 1);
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
      this.#drawCore(rgb, this.smoothedEnergy, spectrum, time);
      this.#drawWaves(rgb, this.smoothedEnergy, spectrum, time);

      requestAnimationFrame(render);
    };

    requestAnimationFrame(render);
  }
}
