import { AudioIO, arrayBufferToBase64 } from './audio/audio-io.js';
import { ReactorUI } from './hud/reactor-ui.js';
import { WorkspacePanel } from './hud/workspace-panel.js';
import { WeatherWidget } from './hud/weather-widget.js';
import { TimerAlert } from './hud/timer-alert.js';
import { UploadManager } from './upload/upload-manager.js';
import { JarvisSocketClient } from './network/ws-client.js';

const micBtn = document.getElementById('micBtn');
const micBtnLabel = document.getElementById('micBtnLabel');
const micHint = document.getElementById('micHint');
const clockTimeEl = document.getElementById('clockTime');
const hwTelemetryEl = document.getElementById('hwTelemetry');
const cpuBarEl = document.getElementById('cpuBar');
const gpuBarEl = document.getElementById('gpuBar');
const ramBarEl = document.getElementById('ramBar');
const cpuValEl = document.getElementById('cpuVal');
const gpuValEl = document.getElementById('gpuVal');
const ramValEl = document.getElementById('ramVal');

let isMicActive = false;
let backendTimeOffsetMs = 0;
// Trava do microfone durante criação de arquivo (estado criando/construindo).
let micLocked = false;
let jobTimerEl = null;
let jobTimerInterval = null;
let jobStartedAt = 0;

function startJobTimer(startedAt) {
  stopJobTimer();
  jobStartedAt = startedAt || Date.now();
  const pill = document.getElementById('statusPill');
  if (!pill) return;
  jobTimerEl = document.createElement('span');
  jobTimerEl.className = 'job-timer';
  jobTimerEl.style.cssText = 'margin-left:8px;font-size:11px;opacity:.75;font-variant-numeric:tabular-nums;';
  pill.appendChild(jobTimerEl);
  const tick = () => {
    if (!jobTimerEl) return;
    const s = Math.max(0, Math.floor((Date.now() - jobStartedAt) / 1000));
    jobTimerEl.textContent = `⏱ ${s}s`;
  };
  tick();
  jobTimerInterval = setInterval(tick, 1000);
}
function stopJobTimer() {
  if (jobTimerInterval) { clearInterval(jobTimerInterval); jobTimerInterval = null; }
  if (jobTimerEl) { jobTimerEl.remove(); jobTimerEl = null; }
}

// Modo silencioso: respostas só na legenda (sem áudio/TTS).
let silentMode = (() => {
  try { return localStorage.getItem('jarvis_silent') === '1'; } catch { return false; }
})();
// Push-to-Talk: toque rápido no ESPAÇO alterna o modo; segurar ESPAÇO fala.
let pttMode = false;
let pttSpaceDown = false;
let pttDownTs = 0;

function renderHardwareTelemetry(t) {
  if (!t) return;
  if (typeof t.cpu === 'number') {
    cpuBarEl.style.width = `${t.cpu}%`;
    cpuValEl.textContent = `${t.cpu}%`;
  }
  if (typeof t.gpu === 'number') {
    gpuBarEl.style.width = `${t.gpu}%`;
    gpuValEl.textContent = `${t.gpu}%`;
  }
  if (typeof t.ram === 'number') {
    ramBarEl.style.width = `${t.ram}%`;
    ramValEl.textContent = `${t.ram}%`;
  }
}

const reactorUI = new ReactorUI();
const workspacePanel = new WorkspacePanel();
const weatherWidget = new WeatherWidget();
const timerAlert = new TimerAlert();

const audioIO = new AudioIO({
  onMicChunk: (pcmBuffer) => {
    // Microfone bloqueado durante criação de arquivo — nada é enviado.
    if (micLocked) return;
    // PTT: no modo push-to-talk, só envia áudio enquanto ESPAÇO está segurado.
    if (pttMode && !pttSpaceDown) return;
    if (socketClient.isOpen() && isMicActive) {
      socketClient.sendJson({
        realtimeInput: {
          audio: {
            mimeType: 'audio/pcm;rate=16000',
            data: arrayBufferToBase64(pcmBuffer)
          }
        }
      });
    }
  },
  onSpeakingStateChange: (isSpeaking) => {
    hwTelemetryEl?.classList.toggle('speaking', isSpeaking);
    if (micLocked && !isSpeaking) return; // preserva CRIANDO ARQUIVO...
    if (isSpeaking) {
      reactorUI.setState('speaking');
    } else if (isMicActive) {
      reactorUI.setState('listening');
    } else {
      reactorUI.setState('standby');
    }
  }
});

new UploadManager({
  onStateChange: (state, label) => {
    reactorUI.setState(state, label);
  },
  onAnalysisComplete: (data) => {
    const names = (data.files || []).map((f) => f.name).join(', ');
    workspacePanel.addAction({
      tool: 'analyze_upload',
      result: { message: `Analisado(s): ${names}` },
      timestamp: new Date().toISOString()
    });
    reactorUI.setJarvisSubtitle(data.analysis);
    if (isMicActive) {
      reactorUI.setState('listening');
    } else {
      reactorUI.setState('standby');
    }
  }
});

const socketClient = new JarvisSocketClient({
  onOpen: () => {
    reactorUI.setConnected(true);
    reactorUI.setState('thinking', 'CONECTANDO');
  },
  onSetupComplete: () => {
    // Voz travada: envia a escolha salva em toda (re)conexão — o servidor
    // só reconecta o Gemini se a voz realmente mudou.
    try {
      const saved = JSON.parse(localStorage.getItem('jarvis_voice_cfg') || '{}');
      if (saved.voiceName === 'Charon' || saved.voiceName === 'Aoede') {
        socketClient.sendJson({ type: 'set_voice', voiceName: saved.voiceName });
      }
    } catch { /* noop */ }
    reactorUI.setState('listening');
  },
  onAction: (action) => {
    if (!micLocked) reactorUI.setState('thinking', 'PENSANDO');
    workspacePanel.addAction(action);
    workspacePanel.loadWorkspaceFiles();
  },
  onJarvisState: (st) => {
    if (!st || typeof st !== 'object') return;
    if (st.state === 'criando_arquivo' || st.state === 'construindo_arquivo') {
      micLocked = true;
      micBtn.classList.add('mic-locked');
      micHint.textContent = '🔒 Microfone bloqueado — arquivo em construção';
      reactorUI.setState('construindo_arquivo', st.label || 'CONSTRUINDO ARQUIVO...');
      startJobTimer(st.startedAt);
      return;
    }
    if (micLocked) {
      micLocked = false;
      stopJobTimer();
      micBtn.classList.remove('mic-locked');
      micHint.textContent = isMicActive
        ? 'Conversando ao vivo — pode falar naturalmente'
        : 'Toque para falar com o J.A.R.V.I.S.';
      // 'falando' -> núcleo mostra FALANDO; demais -> volta ao normal.
      reactorUI.setState(st.state === 'falando' ? 'speaking' : (isMicActive ? 'listening' : 'standby'), st.label || null);
    }
  },
  onSearching: () => {
    if (!micLocked) reactorUI.setState('searching', 'CONSULTANDO REDE...');
  },
  onTelemetry: (telemetry) => {
    renderHardwareTelemetry(telemetry);
  },
  onError: (errMsg) => {
    micHint.textContent = errMsg;
  },
  onDisconnectedReason: (code, reason) => {
    micHint.textContent = `Conexão encerrada (${code}): ${reason}`;
  },
  onSpeakAudio: (b64) => {
    if (!silentMode) audioIO.playPcm24kChunk(b64);
  },
  onWeather: (data) => {
    weatherWidget.show(data);
  },
  onTimerAlert: (alert) => {
    audioIO.playChime();
    timerAlert.show(alert?.label);
    workspacePanel.addAction({
      tool: 'timer_alert',
      result: { message: `Timer${alert?.label ? ` de ${alert.label}` : ''} concluído.` },
      timestamp: new Date().toISOString()
    });
  },
  onServerContent: (sc) => {
    if (sc.interrupted) {
      audioIO.stopAllPlayback();
      if (isMicActive) reactorUI.setState('listening');
    }
    if (sc.inputTranscription?.text) {
      reactorUI.appendUserTranscript(sc.inputTranscription.text);
    }
    if (sc.outputTranscription?.text) {
      reactorUI.appendJarvisTranscript(sc.outputTranscription.text);
    }
    if (sc.modelTurn?.parts) {
      for (const part of sc.modelTurn.parts) {
        if (part.inlineData?.mimeType?.startsWith('audio/pcm') && part.inlineData.data) {
          if (!silentMode) audioIO.playPcm24kChunk(part.inlineData.data);
        }
      }
    }
    if (sc.turnComplete) {
      reactorUI.resetTurnTranscripts();
    }
  },
  onSocketError: () => {
    reactorUI.setConnected(false);
  },
  onClose: () => {
    reactorUI.setConnected(false);
    if (isMicActive) stopMicrophone();
    reactorUI.setState('standby');
  }
});

async function startMicrophone() {
  try {
    micBtn.disabled = true;
    audioIO.ensurePlaybackContext();
    await socketClient.connect();
    await audioIO.startCapture();

    isMicActive = true;
    micBtn.classList.add('active');
    micBtnLabel.textContent = 'PAUSAR CONVERSA';
    micHint.textContent = 'Conversando ao vivo — pode falar naturalmente';
    reactorUI.setState('listening');
  } catch (err) {
    micHint.textContent = err.message.startsWith('Microfone')
      ? err.message
      : `Erro ao ativar microfone: ${err.message}`;
    stopMicrophone();
  } finally {
    micBtn.disabled = false;
  }
}

function stopMicrophone() {
  isMicActive = false;
  audioIO.stopCapture();
  socketClient.close();

  micBtn.classList.remove('active');
  micBtnLabel.textContent = 'INICIAR CONVERSA';
  micHint.textContent = 'Toque para falar com o J.A.R.V.I.S.';
  reactorUI.setState('standby');
}

micBtn.addEventListener('click', () => {
  if (isMicActive) {
    stopMicrophone();
  } else {
    startMicrophone();
  }
});

/* ---------------- Modo silencioso ---------------- */
function initSilentMode() {
  const btn = document.getElementById('silentBtn');
  if (!btn) return;
  const apply = () => {
    btn.classList.toggle('silent-on', silentMode);
    btn.textContent = silentMode ? '🔇' : '🔊';
    btn.title = silentMode
      ? 'Modo silencioso ATIVO — respostas só na legenda'
      : 'Modo silencioso: respostas só na legenda';
    if (silentMode) audioIO.stopAllPlayback();
    try { localStorage.setItem('jarvis_silent', silentMode ? '1' : '0'); } catch { /* noop */ }
  };
  btn.addEventListener('click', () => {
    silentMode = !silentMode;
    apply();
  });
  apply();
}
initSilentMode();

/* ---------------- Push-to-Talk (ESPAÇO) ---------------- */
function isEditableTarget(el) {
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.repeat || isEditableTarget(e.target) || micLocked) return;
  e.preventDefault();
  pttSpaceDown = true;
  pttDownTs = Date.now();
  micBtn.classList.add('ptt-active');
});

window.addEventListener('keyup', (e) => {
  if (e.code !== 'Space' || isEditableTarget(e.target)) return;
  e.preventDefault();
  pttSpaceDown = false;
  micBtn.classList.remove('ptt-active');
  // Toque rápido (<300ms) alterna o modo PTT; segurar apenas transmite.
  if (Date.now() - pttDownTs < 300) {
    pttMode = !pttMode;
    micHint.textContent = pttMode
      ? 'PTT ativo — segure ESPAÇO para falar'
      : 'Conversando ao vivo — pode falar naturalmente';
  }
});

async function initSyncedClock() {
  try {
    const res = await fetch('/api/time');
    const data = await res.json();
    if (typeof data.epochMs === 'number') {
      backendTimeOffsetMs = data.epochMs - Date.now();
    }
  } catch {
    // keep 0 offset
  }

  const updateClock = () => {
    if (!clockTimeEl) return;
    const now = new Date(Date.now() + backendTimeOffsetMs);
    clockTimeEl.textContent = now.toLocaleTimeString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  };
  updateClock();
  setInterval(updateClock, 1000);
}

async function pollTelemetryWhenIdle() {
  const fetchStats = async () => {
    if (socketClient.isOpen()) return;
    try {
      const res = await fetch('/api/telemetry');
      renderHardwareTelemetry(await res.json());
    } catch {
      // ignore
    }
  };
  await fetchStats();
  setInterval(fetchStats, 2000);
}

function initVoiceConfigPanel() {
  const voiceSelect = document.getElementById('ttsVoiceSelect');
  if (!voiceSelect) return;

  const STORAGE_KEY = 'jarvis_voice_cfg';
  let cfg = { voiceName: 'Charon' };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (saved.voiceName === 'Charon' || saved.voiceName === 'Aoede') cfg.voiceName = saved.voiceName;
  } catch { /* defaults */ }

  const applyAndSave = (sendWs = false) => {
    voiceSelect.value = cfg.voiceName;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    if (sendWs && socketClient.isOpen()) {
      socketClient.sendJson({ type: 'set_voice', voiceName: cfg.voiceName });
    }
  };

  voiceSelect.addEventListener('change', () => {
    cfg.voiceName = voiceSelect.value === 'Aoede' ? 'Aoede' : 'Charon';
    applyAndSave(true);
  });

  applyAndSave(false);
}

initVoiceConfigPanel();

Promise.all([
  initSyncedClock(),
  pollTelemetryWhenIdle(),
  workspacePanel.loadNetworkInfo(),
  workspacePanel.loadWorkspaceFiles()
]);
reactorUI.startAnimationLoop(audioIO);
