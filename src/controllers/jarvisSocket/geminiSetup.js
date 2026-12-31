/**
 * Setup e helpers da sessão Gemini Live.
 * Extraído de jarvisSocketController.js.
 */
import { WebSocket } from 'ws';
import { ENV } from '../../config/env.js';
import { JARVIS_TOOLS_GEMINI } from '../../config/jarvisPrompt.js';

// Fonte única de verdade da voz (lockedVoice): espelha `jarvis_voice_cfg` do
// cliente. Só muda via `set_voice` explícito do clique no HUD — nunca por
// fallback, reconexão ou troca de perfil de modelo.
const VOICE_WHITELIST = new Set(['Charon', 'Aoede']);
let lockedVoice = 'Charon';

export function getLockedVoice() {
  return lockedVoice;
}

export function setLockedVoice(v) {
  lockedVoice = v;
}

export function isAllowedVoice(v) {
  return VOICE_WHITELIST.has(v);
}

/** Encerra uma sessão upstream sem deixar listeners/zumbis dispararem. */
export function killUpstream(ws) {
  if (!ws) return;
  try { ws.removeAllListeners(); } catch { /* noop */ }
  try {
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.close(1000, 'replaced');
    }
  } catch { /* noop */ }
}

export function computePcm16Rms(pcmBuffer) {
  const samples = Math.floor(pcmBuffer.length / 2);
  if (samples === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples; i++) {
    const s = pcmBuffer.readInt16LE(i * 2) / 32768;
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / samples);
}

export function buildGeminiSetupMessage(profile, fullSystemPrompt, voiceName = ENV.GEMINI_VOICE) {
  const setup = {
    model: profile.id,
    generationConfig: {
      responseModalities: ['AUDIO'],
      temperature: 0.3,
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName }
        }
      }
    },
    // VAD agressivo: detecta início/fim de fala mais rápido para reduzir a
    // latência entre o usuário terminar de falar e o J.A.R.V.I.S. responder.
    realtimeInputConfig: {
      automaticActivityDetection: {
        disabled: false,
        startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
        endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
        prefixPaddingMs: 80,
        silenceDurationMs: 400
      },
      activityHandling: 'START_OF_ACTIVITY_INTERRUPTS'
    },
    systemInstruction: {
      parts: [{ text: fullSystemPrompt }]
    }
  };

  if (profile.capabilities.transcription) {
    setup.inputAudioTranscription = { languageCodes: ['pt-BR'] };
    setup.outputAudioTranscription = { languageCodes: ['pt-BR'] };
  }
  if (profile.capabilities.tools) {
    setup.tools = JARVIS_TOOLS_GEMINI;
  }
  return { setup };
}

export function adaptOutgoingPayload(rawPayload, profile) {
  if (profile.capabilities.audioInputFormat !== 'mediaChunks') return rawPayload;
  try {
    const parsed = JSON.parse(rawPayload);
    if (parsed.realtimeInput?.audio) {
      return JSON.stringify({ realtimeInput: { mediaChunks: [parsed.realtimeInput.audio] } });
    }
  } catch {
    // keep raw payload
  }
  return rawPayload;
}
