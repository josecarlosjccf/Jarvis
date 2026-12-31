const STATE_META = {
  standby: { label: 'PRONTO', rgb: [167, 139, 250], hex: '#a78bfa' },
  listening: { label: 'OUVINDO', rgb: [52, 211, 153], hex: '#34d399' },
  thinking: { label: 'PENSANDO', rgb: [251, 191, 36], hex: '#fbbf24' },
  searching: { label: 'CONSULTANDO REDE...', rgb: [34, 211, 238], hex: '#22d3ee' },
  criando_arquivo: { label: 'CRIANDO ARQUIVO...', rgb: [255, 176, 0], hex: '#ffb000' },
  construindo_arquivo: { label: 'CONSTRUINDO ARQUIVO...', rgb: [255, 176, 0], hex: '#ffb000' },
  speaking: { label: 'FALANDO', rgb: [244, 114, 182], hex: '#f472b6' }
};

const TICK_COUNT = 44;

function isThinkingBoost(state) {
  return state === 'thinking' || state === 'searching'
    || state === 'criando_arquivo' || state === 'construindo_arquivo';
}
const WAVE_SAMPLES = 48;
const TAU = Math.PI * 2;

const WAVE_ENV = new Float32Array(WAVE_SAMPLES + 1);
for (let i = 0; i <= WAVE_SAMPLES; i++) {
  WAVE_ENV[i] = Math.sin((i / WAVE_SAMPLES) * Math.PI);
}

/* ------------------------------------------------------------------ */
/* Geometria 3D — poliedros wireframe do núcleo                         */
/* ------------------------------------------------------------------ */

const PHI = (1 + Math.sqrt(5)) / 2;

// Icosaedro: 12 vértices, arestas derivadas por distância mínima
const ICO_VERTS = [
  [0, -1, -PHI], [0, -1, PHI], [0, 1, -PHI], [0, 1, PHI],
  [-1, -PHI, 0], [-1, PHI, 0], [1, -PHI, 0], [1, PHI, 0],
  [-PHI, 0, -1], [-PHI, 0, 1], [PHI, 0, -1], [PHI, 0, 1]
];

// Octaedro: 6 vértices
const OCT_VERTS = [
  [1, 0, 0], [-1, 0, 0],
  [0, 1, 0], [0, -1, 0],
  [0, 0, 1], [0, 0, -1]
];

function buildEdges(verts) {
  const edges = [];
  let minDist = Infinity;
  const dists = [];
  for (let i = 0; i < verts.length; i++) {
    for (let j = i + 1; j < verts.length; j++) {
      const dx = verts[i][0] - verts[j][0];
      const dy = verts[i][1] - verts[j][1];
      const dz = verts[i][2] - verts[j][2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      dists.push({ i, j, d });
      if (d < minDist) minDist = d;
    }
  }
  const threshold = minDist * 1.05;
  for (const e of dists) {
    if (e.d <= threshold) edges.push([e.i, e.j]);
  }
  return edges;
}

const ICO_EDGES = buildEdges(ICO_VERTS);
const OCT_EDGES = buildEdges(OCT_VERTS);

/** Projeta um vértice 3D rotacionado para 2D com perspectiva fraca. */
function projectVert(v, cosX, sinX, cosY, sinY, cx, cy, radius) {
  // rotação Y
  const x1 = v[0] * cosY + v[2] * sinY;
  const z1 = -v[0] * sinY + v[2] * cosY;
  const y1 = v[1];
  // rotação X
  const y2 = y1 * cosX - z1 * sinX;
  const z2 = y1 * sinX + z1 * cosX;
  const persp = 1 / (1 + z2 * 0.32);
  return {
    x: cx + x1 * persp * radius,
    y: cy + y2 * persp * radius,
    depth: z2 // -1 (fundo) .. 1 (frente)
  };
}

function drawPolyhedron(ctx, verts, edges, cosX, sinX, cosY, sinY, cx, cy, radius, rgb, alphaScale, lineWidth) {
  const projected = new Array(verts.length);
  for (let i = 0; i < verts.length; i++) {
    projected[i] = projectVert(verts[i], cosX, sinX, cosY, sinY, cx, cy, radius);
  }

  // Arestas — duas passadas: glow difuso + fio nítido, alpha por profundidade
  for (const pass of [
    { w: lineWidth * 3.2, a: 0.10 * alphaScale },
    { w: lineWidth, a: 0.85 * alphaScale }
  ]) {
    ctx.lineWidth = pass.w;
    ctx.lineCap = 'round';
    for (const [a, b] of edges) {
      const pa = projected[a];
      const pb = projected[b];
      const depth = (pa.depth + pb.depth) * 0.5;
      const alpha = pass.a * (0.35 + 0.65 * ((depth + 1) * 0.5));
      ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
  }

  // Vértices — pontos luminosos
  for (const p of projected) {
    const depthAlpha = 0.3 + 0.7 * ((p.depth + 1) * 0.5);
    ctx.fillStyle = `rgba(${rgb}, ${(0.75 * depthAlpha * alphaScale).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.8, 0, TAU);
    ctx.fill();
  }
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

  /** Orbe de partículas: núcleo roxo/rosa choque + partículas orbitais.
   *  As cores de estado (rgb) aparecem SÓ nos acentos de fala/estado. */
  #drawCore(rgb, energy, spectrum, time) {
    const ctx = this.coreCtx;
    const w = this.coreCanvas.width;
    const h = this.coreCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const [sr, sg, sb] = rgb; // cor do estado — só acentos

    ctx.clearRect(0, 0, w, h);

    // Núcleo roxo <-> rosa choque: troca de matiz contínua e lenta
    const hueMix = 0.5 + 0.5 * Math.sin(time * 0.35);
    const coreR = Math.round(124 + (255 - 124) * hueMix);   // 124 -> 255
    const coreG = Math.round(58 * (1 - hueMix * 0.75));     // 58 -> ~14
    const coreB = Math.round(237 * (1 - hueMix * 0.35) + 120 * hueMix * 0.35);

    const baseR = 120 + energy * 26 + Math.sin(time * 1.7) * 4;

    // 1. Halo profundo roxo/rosa (sempre escuro, nunca neon claro)
    const halo = ctx.createRadialGradient(cx, cy, 8, cx, cy, baseR * 2.6);
    halo.addColorStop(0, `rgba(${coreR}, ${coreG}, ${coreB}, ${0.34 + energy * 0.3})`);
    halo.addColorStop(0.45, `rgba(${coreR * 0.6 | 0}, ${coreG}, ${coreB * 0.8 | 0}, ${0.14 + energy * 0.14})`);
    halo.addColorStop(1, 'rgba(20, 4, 30, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR * 2.6, 0, TAU);
    ctx.fill();

    // 2. Esfera de partículas (Fibonacci) — gira no eixo Y, profundidade por alpha
    if (!this._orbPts) {
      this._orbPts = [];
      const N = 130, golden = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < N; i++) {
        const y = 1 - (i / (N - 1)) * 2;
        const rad = Math.sqrt(1 - y * y);
        const th = golden * i;
        this._orbPts.push({
          x: Math.cos(th) * rad, y, z: Math.sin(th) * rad,
          sp: 0.5 + (i % 5) * 0.22, sz: 0.8 + (i % 3) * 0.5
        });
      }
    }
    const rotY = time * 0.45;
    const rotX = 0.35 + time * 0.12;
    const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
    const cosX = Math.cos(rotX), sinX = Math.sin(rotX);
    const proj = this._orbPts.map((p) => {
      // rotação Y
      let x = p.x * cosY + p.z * sinY;
      let z = -p.x * sinY + p.z * cosY;
      // rotação X
      let y = p.y * cosX - z * sinX;
      z = p.y * sinX + z * cosX;
      return { x, y, z, sp: p.sp, sz: p.sz };
    });

    // Partículas traseiras primeiro (painter's algorithm)
    proj.sort((a, b) => a.z - b.z);
    for (const p of proj) {
      const px = cx + p.x * baseR * 1.15;
      const py = cy + p.y * baseR * 1.15;
      const depth = (p.z + 1) / 2; // 0 fundo -> 1 frente
      const alpha = 0.12 + depth * 0.75;
      const size = p.sz * (0.7 + depth * 0.9);
      // Partículas roxas na frente, rosa choque atrás — mistura por profundidade
      const pr = Math.round(coreR * 0.55 + 200 * (1 - depth) * hueMix * 0.4);
      const pg = Math.round(coreG * 0.6 + 40 * (1 - depth));
      const pb = Math.round(coreB * 0.6 + 90 * (1 - depth));
      ctx.fillStyle = `rgba(${pr}, ${pg}, ${pb}, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py, size, 0, TAU);
      ctx.fill();
    }

    // 3. Linhas de energia ligando partículas próximas (amostra)
    ctx.lineWidth = 0.7;
    const step = 4;
    for (let i = 0; i < proj.length; i += step) {
      for (let j = i + step; j < Math.min(i + step * 3, proj.length); j++) {
        const a = proj[i], b = proj[j];
        const dx = (a.x - b.x), dy = (a.y - b.y), dz = (a.z - b.z);
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 0.09 && (a.z + b.z) > 0) {
          const alpha = (1 - d2 / 0.09) * 0.16 * ((a.z + b.z) / 2 + 0.5);
          ctx.strokeStyle = `rgba(${coreR}, ${coreG}, ${coreB}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(cx + a.x * baseR * 1.15, cy + a.y * baseR * 1.15);
          ctx.lineTo(cx + b.x * baseR * 1.15, cy + b.y * baseR * 1.15);
          ctx.stroke();
        }
      }
    }

    // 4. Núcleo pulsante central — branco quente -> roxo
    const pulse = 6 + energy * 14 + Math.sin(time * 3.2) * (2 + energy * 4);
    const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, pulse * 2.6);
    coreGrad.addColorStop(0, 'rgba(255,255,255,0.95)');
    coreGrad.addColorStop(0.35, `rgba(${coreR}, ${coreG}, ${coreB}, 0.85)`);
    coreGrad.addColorStop(1, `rgba(${coreR}, ${coreG}, ${coreB}, 0)`);
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, pulse * 2.6, 0, TAU);
    ctx.fill();

    // 5. Anel de acento do ESTADO (único lugar onde a cor de fala aparece)
    const ringR = baseR * 1.32;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    const segs = 48;
    const spin = time * (isThinkingBoost(this.currentState) ? 2.4 : 0.7);
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * TAU + spin;
      const a1 = a0 + TAU / segs * 0.55;
      const bin = spectrum[i % spectrum.length] || 0;
      const boost = isThinkingBoost(this.currentState) ? Math.abs(Math.sin(time * 5 + i)) * 6 : 0;
      const rr = ringR + bin * 16 + boost;
      ctx.beginPath();
      ctx.arc(cx, cy, rr, a0, a1);
      ctx.strokeStyle = `rgba(${sr}, ${sg}, ${sb}, ${0.35 + bin * 0.55})`;
      ctx.stroke();
    }

    // 6. Partículas orbitais externas — cor do estado
    for (let i = 0; i < 14; i++) {
      const pAngle = time * (0.4 + (i % 3) * 0.16) + i * 0.55;
      const pDist = baseR * 1.55 + (i % 4) * 9 + energy * 12;
      const px = cx + Math.cos(pAngle) * pDist;
      const py = cy + Math.sin(pAngle) * pDist * 0.42; // perspectiva achatada
      ctx.fillStyle = `rgba(${sr}, ${sg}, ${sb}, ${0.3 + (i % 2) * 0.35})`;
      ctx.beginPath();
      ctx.arc(px, py, 1.4 + (i % 2) * 0.7, 0, TAU);
      ctx.fill();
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
      this.#drawCore(rgb, this.smoothedEnergy, spectrum, time);
      this.#drawWaves(rgb, this.smoothedEnergy, spectrum, time);

      requestAnimationFrame(render);
    };

    requestAnimationFrame(render);
  }
}
