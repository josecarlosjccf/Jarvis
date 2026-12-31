import { WebSocketServer, WebSocket } from 'ws';
import { ENV, GEMINI_LIVE_PROFILES } from '../config/env.js';
import { JARVIS_SYSTEM_PROMPT } from '../config/jarvisPrompt.js';
import { getBrasiliaNow } from '../services/timeSyncService.js';
import {
  getLockedVoice,
  setLockedVoice,
  isAllowedVoice,
  killUpstream,
  buildGeminiSetupMessage,
  adaptOutgoingPayload
} from './jarvisSocket/geminiSetup.js';
import { createFallbackPipeline } from './jarvisSocket/fallbackPipeline.js';

export function attachJarvisWebSocket({
  server,
  memory,
  hardware,
  aiRouter,
  executeSystemTool,
  hub
}) {
  const serversArr = Array.isArray(server) ? server : [server];
  const wsss = serversArr.map(
    (srv) => new WebSocketServer({ server: srv, path: '/ws/jarvis' })
  );
  // Registro de sessões vivas: propaga troca de voz e evita sessões
  // concorrentes com vozes diferentes (abas/abas antigas).
  const sessions = new Set();

  const buildFullSystemPrompt = () => {
    const nowInfo = getBrasiliaNow();
    return `${JARVIS_SYSTEM_PROMPT}\n\n${nowInfo.promptLine}${memory.buildMemoryPromptBlock()}`;
  };

  const handleConnection = (clientWs) => {
    const upstreamBaseUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${ENV.GEMINI_API_KEY}`;

    let activeWs = null;
    let activeProfile = GEMINI_LIVE_PROFILES[0];
    let activeReady = false;
    let clientNotifiedSetup = false;
    let clientClosed = false;
    let reconnectRetries = 0;
    let sessionVoiceName = getLockedVoice();

    const pendingMessages = [];
    const conversationHistory = memory.getRecentTurnsForChat(8);
    let currentInputBuffer = '';
    let currentOutputBuffer = '';

    // Handle de sessão para o registry global (propagação de voz).
    const session = {
      get voice() { return sessionVoiceName; },
      set voice(v) { sessionVoiceName = v; },
      liveActive: () => fallback.isActive() === false && activeWs && activeWs.readyState === WebSocket.OPEN,
      reconnectLive: () => {
        if (clientClosed || fallback.isActive()) return;
        reconnectRetries = 0;
        connectGemini(0);
      }
    };
    sessions.add(session);

    const sendToClient = (payload) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    // TTS unificado: qualquer texto (fallback LLM, tools, alertas) vira áudio
    // PCM 24kHz na voz travada (Charon/Aoede) via Gemini — nunca speechSynthesis.
    const speakViaGemini = (rawText, signal = null) => {
      (async () => {
        try {
          for await (const b64 of aiRouter.synthesizeSpeechStream(rawText, getLockedVoice(), signal)) {
            if (clientClosed || signal?.aborted) return;
            sendToClient({ jarvisSpeakAudio: { data: b64 } });
          }
        } catch (err) {
          if (err?.name !== 'AbortError') {
            console.warn(`[TTS] Falha na síntese unificada: ${err.message}`);
          }
        }
      })();
    };

    const pushHistory = (role, text) => {
      const cleaned = (text || '').trim();
      if (!cleaned) return;
      conversationHistory.push({ role, content: cleaned });
      if (conversationHistory.length > 16) {
        conversationHistory.splice(0, conversationHistory.length - 16);
      }
      memory.recordTurn(role, cleaned);
      memory.logInternal(`${role}: ${cleaned.slice(0, 180)}`);
    };

    const ensureSetupNotified = () => {
      if (!clientNotifiedSetup) {
        clientNotifiedSetup = true;
        sendToClient({ setupComplete: {} });
      }
    };

    const injectUploadContext = ({ processedFiles, analysis }) => {
      const fileNames = processedFiles.map((f) => f.name).join(', ');
      pushHistory('user', `[Arquivos enviados para análise: ${fileNames}]`);
      pushHistory('assistant', analysis);

      if (!fallback.isActive() && activeReady && activeWs && activeWs.readyState === WebSocket.OPEN) {
        const parts = [];
        for (const f of processedFiles) {
          if (f.base64 && f.kind === 'image') {
            parts.push({ inlineData: { mimeType: f.mimeType, data: f.base64 } });
          } else if (f.extractedText !== null) {
            parts.push({ text: `[Conteúdo de ${f.name}]:\n${f.extractedText.slice(0, 12000)}` });
          }
        }
        parts.push({
          text: `[Contexto atualizado: o usuário enviou os arquivos (${fileNames}). Resumo já gerado: ${analysis}. Use essas informações caso ele faça perguntas por voz.]`
        });

        activeWs.send(
          JSON.stringify({
            clientContent: { turns: [{ role: 'user', parts }], turnComplete: false }
          })
        );
      }
    };

    const removeInjector = hub.addInjector(injectUploadContext);
    const removeClient = hub.addClient(clientWs);
    const removeSpeaker = hub.addSpeaker((text) => {
      if (clientClosed) return false;
      if (!fallback.isActive() && activeReady && activeWs && activeWs.readyState === WebSocket.OPEN) {
        activeWs.send(
          JSON.stringify({
            clientContent: {
              turns: [
                {
                  role: 'user',
                  parts: [{ text: `[AVISO DO SISTEMA: fale exatamente agora em voz alta e de forma natural]: ${text}` }]
                }
              ],
              turnComplete: true
            }
          })
        );
        return true;
      }
      // Live indisponível: sintetiza o aviso via Gemini TTS na voz travada.
      speakViaGemini(text);
      return true;
    });

    // Pipeline de fallback (STT -> intents/LLM -> TTS unificado) com estado
    // próprio: ver src/controllers/jarvisSocket/fallbackPipeline.js.
    const fallback = createFallbackPipeline({
      aiRouter,
      executeSystemTool,
      conversationHistory,
      sendToClient,
      pushHistory,
      buildFullSystemPrompt,
      speakViaGemini,
      isClientClosed: () => clientClosed,
      ensureSetupNotified,
      deactivateLive: () => {
        activeReady = false;
        activeWs = null;
      },
      onResumeLive: () => {
        reconnectRetries = 0;
        connectGemini(0);
      }
    });

    const connectGemini = (profileIndex) => {
      if (clientClosed) return;
      if (aiRouter.isGeminiInCooldown() || profileIndex >= GEMINI_LIVE_PROFILES.length) {
        fallback.enter('Gemini indisponível ou em cooldown');
        return;
      }

      // Mata qualquer sessão upstream anterior antes de abrir a nova —
      // impede duas sessões Live falando com vozes diferentes ao mesmo tempo.
      killUpstream(activeWs);
      activeWs = null;
      activeReady = false;

      const profile = GEMINI_LIVE_PROFILES[profileIndex];
      activeProfile = profile;

      const upstreamWs = new WebSocket(upstreamBaseUrl);
      activeWs = upstreamWs;
      let setupDoneForThisConn = false;
      let handedOff = false;

      const handleFailure = (reasonDesc, isQuota = false) => {
        if (handedOff || clientClosed) return;
        handedOff = true;
        if (isQuota) {
          aiRouter.markGeminiCooldown(60000, reasonDesc);
          fallback.enter(reasonDesc);
          return;
        }
        if (profileIndex + 1 < GEMINI_LIVE_PROFILES.length) {
          connectGemini(profileIndex + 1);
        } else {
          aiRouter.markGeminiCooldown(60000, reasonDesc);
          fallback.enter(reasonDesc);
        }
      };

      upstreamWs.on('open', () => {
        if (clientClosed || activeWs !== upstreamWs) {
          upstreamWs.close();
          return;
        }
        upstreamWs.send(
          JSON.stringify(buildGeminiSetupMessage(profile, buildFullSystemPrompt(), sessionVoiceName))
        );
        console.log(`[VOICE LOCK] Conectado com: ${sessionVoiceName} (${profile.id})`);
      });

      upstreamWs.on('message', async (rawData) => {
        if (activeWs !== upstreamWs) return;
        const text =
          typeof rawData === 'string'
            ? rawData
            : Buffer.isBuffer(rawData)
              ? rawData.toString('utf8')
              : String(rawData);

        let msg;
        try {
          msg = JSON.parse(text);
        } catch {
          return;
        }

        if (msg.goAway) {
          console.log('[Núcleo] Renovação silenciosa de sessão Live solicitada...');
          if (activeWs === upstreamWs) {
            killUpstream(upstreamWs);
            reconnectRetries = 0;
            connectGemini(profileIndex);
          }
          return;
        }

        if (msg.setupComplete) {
          setupDoneForThisConn = true;
          activeReady = true;
          reconnectRetries = 0;
          console.log(`[Núcleo] Sessão ativa via ${profile.id}`);
          while (pendingMessages.length > 0) {
            upstreamWs.send(adaptOutgoingPayload(pendingMessages.shift(), profile));
          }
          ensureSetupNotified();
          return;
        }

        if (msg.serverContent) {
          if (msg.serverContent.inputTranscription?.text) {
            currentInputBuffer += msg.serverContent.inputTranscription.text;
          }
          if (msg.serverContent.outputTranscription?.text) {
            currentOutputBuffer += msg.serverContent.outputTranscription.text;
          }
          if (msg.serverContent.turnComplete || msg.serverContent.interrupted) {
            pushHistory('user', currentInputBuffer);
            pushHistory('assistant', currentOutputBuffer);
            currentInputBuffer = '';
            currentOutputBuffer = '';
          }
        }

        if (msg.toolCall?.functionCalls?.length) {
          const functionResponses = [];
          for (const call of msg.toolCall.functionCalls) {
            if (
              call.name === 'pesquisar_web' ||
              call.name === 'ler_pagina_web' ||
              call.name === 'consultar_clima' ||
              call.name === 'get_weather'
            ) {
              sendToClient({ jarvisStatus: 'searching' });
            }
            let result;
            try {
              result = await executeSystemTool(call.name, call.args || {}, conversationHistory);
            } catch (err) {
              result = { success: false, error: err.message };
            }

            functionResponses.push({
              id: call.id,
              name: call.name,
              response: { output: result }
            });

            sendToClient({
              jarvisAction: {
                id: call.id,
                tool: call.name,
                args: call.args || {},
                result,
                timestamp: getBrasiliaNow().isoSaoPaulo
              }
            });
          }

          if (upstreamWs.readyState === WebSocket.OPEN) {
            upstreamWs.send(JSON.stringify({ toolResponse: { functionResponses } }));
          }
          return;
        }

        sendToClient(msg);
      });

      upstreamWs.on('close', (code, reason) => {
        if (activeWs !== upstreamWs || handedOff || clientClosed) return;
        const reasonStr = reason ? reason.toString() : '';
        const isHardError = /429|503|quota|resource_exhausted|rate/i.test(reasonStr);

        // Never fall back due to normal idle/renewal closures; do 1 fast silent reconnect first
        if (!isHardError && setupDoneForThisConn && reconnectRetries < 1) {
          reconnectRetries++;
          handedOff = true;
          console.log(`[Núcleo] Reconexão silenciosa rápida (${code})...`);
          setTimeout(() => {
            if (!clientClosed && !fallback.isActive()) connectGemini(profileIndex);
          }, 350);
          return;
        }

        if (!setupDoneForThisConn || isHardError || (code !== 1000 && code !== 1005)) {
          console.error(`[Núcleo] Conexão primária encerrada (${code}): ${reasonStr}`);
          handleFailure(`close ${code} ${reasonStr}`, isHardError);
          return;
        }
        sendToClient({ jarvisStatus: 'disconnected', code, reason: reasonStr });
        if (clientWs.readyState === WebSocket.OPEN) clientWs.close();
      });

      upstreamWs.on('error', (err) => {
        if (activeWs !== upstreamWs || handedOff || clientClosed) return;
        const isQuota = /429|quota|resource_exhausted/i.test(err.message);
        console.error(`[Núcleo] Erro na conexão primária: ${err.message}`);
        handleFailure(err.message, isQuota);
      });
    };

    connectGemini(0);

    const telemetryInterval = setInterval(async () => {
      if (clientClosed || clientWs.readyState !== WebSocket.OPEN) return;
      try {
        sendToClient({ jarvisTelemetry: await hardware.getSnapshot() });
      } catch {
        // ignore telemetry error
      }
    }, 1800);

    clientWs.on('message', (data) => {
      const payload = typeof data === 'string' ? data : data.toString('utf8');
      try {
        const ctrl = JSON.parse(payload);
        if (ctrl?.type === 'set_voice') {
          const v = ctrl.voiceName;
          if (isAllowedVoice(v)) {
            const changed = v !== getLockedVoice();
            setLockedVoice(v);
            if (changed) {
              console.log(`[VOICE SWITCH] ${v} (clique do usuário no HUD)`);
              // Propaga para TODAS as sessões vivas: atualiza a voz de cada
              // uma e reconecta qualquer Live ativa — nunca fica sessão
              // concorrente com voz diferente.
              for (const s of sessions) {
                s.voice = v;
                if (s.liveActive()) s.reconnectLive();
              }
            } else {
              sessionVoiceName = v;
            }
          }
          return;
        }
      } catch {
        // not a control message
      }
      if (fallback.isActive()) {
        try {
          const parsed = JSON.parse(payload);
          if (parsed.realtimeInput?.audio?.data) {
            fallback.handleAudioChunk(parsed.realtimeInput.audio.data);
          }
        } catch {
          // ignore malformed chunk
        }
        return;
      }

      if (activeReady && activeWs && activeWs.readyState === WebSocket.OPEN) {
        activeWs.send(adaptOutgoingPayload(payload, activeProfile));
      } else {
        // Cap defensivo: evita crescimento ilimitado enquanto a sessão sobe.
        if (pendingMessages.length > 500) pendingMessages.splice(0, pendingMessages.length - 500);
        pendingMessages.push(payload);
      }
    });

    clientWs.on('close', () => {
      clientClosed = true;
      sessions.delete(session);
      clearInterval(telemetryInterval);
      fallback.abort();
      pushHistory('user', currentInputBuffer);
      pushHistory('assistant', currentOutputBuffer);
      currentInputBuffer = '';
      currentOutputBuffer = '';
      removeInjector();
      removeClient();
      removeSpeaker();
      if (activeWs && (activeWs.readyState === WebSocket.OPEN || activeWs.readyState === WebSocket.CONNECTING)) {
        activeWs.close();
      }
    });
  };

  for (const wss of wsss) {
    wss.on('connection', handleConnection);
  }
}
