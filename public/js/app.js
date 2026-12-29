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
    try {
      const saved = JSON.parse(localStorage.getItem('jarvis_voice_cfg') || '{}');
      if (saved.voiceName === 'Aoede' && !window.__jarvisVoiceSynced) {
        window.__jarvisVoiceSynced = true;
        socketClient.sendJson({ type: 'set_voice', voiceName: 'Aoede' });
      }
    } catch { /* noop */ }
    reactorUI.setState('listening');
  },
  onAction: (action) => {
    reactorUI.setState('thinking', 'PENSANDO');
    workspacePanel.addAction(action);
    workspacePanel.loadWorkspaceFiles();
  },
  onSearching: () => {
    reactorUI.setState('searching', 'CONSULTANDO REDE...');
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
  onFallbackSpeak: (text) => {
    audioIO.speakWithUnifiedTts(text);
  },
  onSpeak: (text) => {
    audioIO.speakWithUnifiedTts(text);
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
          audioIO.playPcm24kChunk(part.inlineData.data);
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
  const vadRange = document.getElementById('vadRange');
  const vadVal = document.getElementById('vadSensVal');
  if (!voiceSelect || !vadRange) return;

  const STORAGE_KEY = 'jarvis_voice_cfg';
  let cfg = { voiceName: 'Charon', vad: 0.022 };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (saved.voiceName === 'Charon' || saved.voiceName === 'Aoede') cfg.voiceName = saved.voiceName;
    if (Number.isFinite(Number(saved.vad))) cfg.vad = Number(saved.vad);
  } catch { /* defaults */ }

  const applyAndSave = (sendWs = false) => {
    voiceSelect.value = cfg.voiceName;
    vadRange.value = String(cfg.vad);
    vadVal.textContent = `${Number(cfg.vad).toFixed(3)}`;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    if (sendWs && socketClient.isOpen()) {
      socketClient.sendJson({ type: 'set_voice', voiceName: cfg.voiceName });
    }
  };

  voiceSelect.addEventListener('change', () => {
    cfg.voiceName = voiceSelect.value === 'Aoede' ? 'Aoede' : 'Charon';
    applyAndSave(true);
  });
  vadRange.addEventListener('input', () => {
    cfg.vad = parseFloat(vadRange.value);
    applyAndSave(false);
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
