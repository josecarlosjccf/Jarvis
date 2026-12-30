import { WebSocketServer, WebSocket } from 'ws';
import { ENV, GEMINI_LIVE_PROFILES } from '../config/env.js';
import { JARVIS_SYSTEM_PROMPT, JARVIS_TOOLS_GEMINI } from '../config/jarvisPrompt.js';
import { getBrasiliaNow } from '../services/timeSyncService.js';
import { pesquisarWeb, shouldSearchWeb } from '../services/webSearchService.js';
import { detectIntent } from '../services/intentService.js';

// Fonte única de verdade da voz (lockedVoice): espelha `jarvis_voice_cfg` do
// cliente. Só muda via `set_voice` explícito do clique no HUD — nunca por
// fallback, reconexão ou troca de perfil de modelo.
const VOICE_WHITELIST = new Set(['Charon', 'Aoede']);
let lockedVoice = 'Charon';

/** Encerra uma sessão upstream sem deixar listeners/zumbis dispararem. */
function killUpstream(ws) {
  if (!ws) return;
  try { ws.removeAllListeners(); } catch { /* noop */ }
  try {
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.close(1000, 'replaced');
    }
  } catch { /* noop */ }
}

function computePcm16Rms(pcmBuffer) {
  const samples = Math.floor(pcmBuffer.length / 2);
  if (samples === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples; i++) {
    const s = pcmBuffer.readInt16LE(i * 2) / 32768;
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / samples);
}

function buildGeminiSetupMessage(profile, fullSystemPrompt, voiceName = ENV.GEMINI_VOICE) {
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

function adaptOutgoingPayload(rawPayload, profile) {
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
    let fallbackMode = false;
    let resumeTimer = null;
    let reconnectRetries = 0;
    let sessionVoiceName = lockedVoice;

    const pendingMessages = [];
    const conversationHistory = memory.getRecentTurnsForChat(8);
    let currentInputBuffer = '';
    let currentOutputBuffer = '';

    let vadChunks = [];
    let speechActive = false;
    let silentChunkCount = 0;
    let fallbackBusy = false;
    let fallbackAbort = null; // AbortController do pipeline fallback (barge-in)

    // Handle de sessão para o registry global (propagação de voz).
    const session = {
      get voice() { return sessionVoiceName; },
      set voice(v) { sessionVoiceName = v; },
      liveActive: () => !fallbackMode && activeWs && activeWs.readyState === WebSocket.OPEN,
      reconnectLive: () => {
        if (clientClosed || fallbackMode) return;
        reconnectRetries = 0;
        connectGemini(0);
      }
    };
    sessions.add(session);
    // Diagnóstico de latência: timestamp do último chunk de áudio do usuário
    // e flag para logar uma vez por turno (fim da fala → 1º áudio/texto).
    let lastUserAudioTs = 0;
    let turnLatencyLogged = false;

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
          for await (const b64 of aiRouter.synthesizeSpeechStream(rawText, lockedVoice, signal)) {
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

    const injectUploadContext = ({ processedFiles, analysis }) => {
      const fileNames = processedFiles.map((f) => f.name).join(', ');
      pushHistory('user', `[Arquivos enviados para análise: ${fileNames}]`);
      pushHistory('assistant', analysis);

      if (!fallbackMode && activeReady && activeWs && activeWs.readyState === WebSocket.OPEN) {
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
      if (!fallbackMode && activeReady && activeWs && activeWs.readyState === WebSocket.OPEN) {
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

    const enterFallbackMode = (reason) => {
      if (fallbackMode || clientClosed) return;
      fallbackMode = true;
      activeReady = false;
      activeWs = null;
      console.warn(`[Núcleo] Modo fallback STT -> LLM -> TTS ativado silenciosamente (${reason}).`);

      if (!clientNotifiedSetup) {
        clientNotifiedSetup = true;
        sendToClient({ setupComplete: {} });
      }

      if (resumeTimer) clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => {
        resumeTimer = null;
        if (!clientClosed && fallbackMode && !aiRouter.isGeminiInCooldown()) {
          console.log('[Núcleo] Tentando retomar sessão primária automaticamente...');
          fallbackMode = false;
          reconnectRetries = 0;
          connectGemini(0);
        }
      }, 61000);
      if (resumeTimer.unref) resumeTimer.unref();
    };

    const processFallbackSpeech = async (pcmBuffer) => {
      if (fallbackBusy || clientClosed) return;
      fallbackBusy = true;

      try {
        fallbackAbort = new AbortController();
        const tStt = Date.now();
        const transcript = await aiRouter.transcribeAudioGroq(pcmBuffer, 16000, fallbackAbort.signal);
        console.log(`[Latência][fallback] STT: ${Date.now() - tStt}ms`);
        if (!transcript || transcript.length < 2) return;

        sendToClient({ serverContent: { inputTranscription: { text: transcript } } });
        pushHistory('user', transcript);

        // Detecção de intenção local: cobre comandos de sistema, clima,
        // timers e afins mesmo quando o LLM de fallback não tem Tool Calling.
        const intent = detectIntent(transcript);
        if (intent) {
          sendToClient({ jarvisStatus: 'thinking' });
          let intentResult;
          try {
            intentResult = await executeSystemTool(intent.tool, intent.args, conversationHistory);
          } catch (err) {
            intentResult = { success: false, error: err.message };
          }
          const replyText = intentResult?.success
            ? (intentResult.message || 'Feito, senhor.')
            : `Não consegui completar isso: ${intentResult?.error || 'erro desconhecido'}.`;
          pushHistory('assistant', replyText);
          sendToClient({
            jarvisAction: {
              id: `intent-${Date.now()}`,
              tool: intent.tool,
              args: intent.args,
              result: intentResult,
              timestamp: getBrasiliaNow().isoSaoPaulo
            }
          });
          sendToClient({ serverContent: { outputTranscription: { text: replyText } } });
          speakViaGemini(replyText, fallbackAbort?.signal);
          sendToClient({ serverContent: { turnComplete: true } });
          return;
        }

        // Sliding window: envia apenas os últimos 8 turnos ao LLM de fallback.
        const recentHistory = conversationHistory.slice(-8);
        let turnHistory = recentHistory;
        if (shouldSearchWeb(transcript)) {
          sendToClient({ jarvisStatus: 'searching' });
          try {
            const searchData = await pesquisarWeb(transcript);
            if (searchData.results?.length > 0) {
              const nowInfo = getBrasiliaNow();
              const formatted = searchData.results
                .slice(0, 5)
                .map((r, idx) => `[${idx + 1}] ${r.title}\nResumo: ${r.snippet}\nLink: ${r.url}`)
                .join('\n\n');
              turnHistory = [
                ...recentHistory.slice(0, -1),
                {
                  role: 'user',
                  content: `${transcript}\n\n[Dados reais pesquisados na internet em ${nowInfo.dateStr} ${nowInfo.timeStr} (UTC-3)]:\n${formatted}\n\nResponda diretamente como J.A.R.V.I.S. usando os dados acima.`
                }
              ];
            }
          } catch {
            // proceed without search context
          }
        }

        const tLlm = Date.now();
        const { text: reply } = await aiRouter.generateFallbackReply({
          history: turnHistory,
          systemPrompt: buildFullSystemPrompt(),
          executeTool: (name, args) => executeSystemTool(name, args, conversationHistory),
          onAction: (action) => sendToClient({ jarvisAction: action }),
          abortSignal: fallbackAbort.signal
        });
        console.log(`[Latência][fallback] LLM: ${Date.now() - tLlm}ms`);

        pushHistory('assistant', reply);
        sendToClient({ serverContent: { outputTranscription: { text: reply } } });
        speakViaGemini(reply, fallbackAbort?.signal);
        sendToClient({ serverContent: { turnComplete: true } });
      } catch (err) {
        if (err?.name !== 'AbortError') {
          console.error(`[Núcleo] Erro no pipeline fallback: ${err.message}`);
        }
      } finally {
        fallbackBusy = false;
        fallbackAbort = null;
      }
    };

    const handleFallbackAudioChunk = (base64Pcm) => {
      if (fallbackBusy) return;
      const pcmBuffer = Buffer.from(base64Pcm, 'base64');
      const rms = computePcm16Rms(pcmBuffer);

      if (rms > 0.022 || (speechActive && rms > 0.014)) {
        if (!speechActive) {
          speechActive = true;
          // Barge-in: usuário começou a falar → cancela STT/LLM em andamento.
          if (fallbackAbort) {
            try { fallbackAbort.abort(); } catch { /* noop */ }
          }
          sendToClient({ serverContent: { interrupted: true } });
        }
        silentChunkCount = 0;
        vadChunks.push(pcmBuffer);
        if (vadChunks.length > 750) {
          const merged = Buffer.concat(vadChunks);
          vadChunks = [];
          speechActive = false;
          silentChunkCount = 0;
          processFallbackSpeech(merged);
        }
      } else if (speechActive) {
        vadChunks.push(pcmBuffer);
        silentChunkCount++;
        // ~384ms silence window (chunks de 32ms): fim de fala rápido no fallback
        if (silentChunkCount >= 12) {
          const merged = Buffer.concat(vadChunks);
          vadChunks = [];
          speechActive = false;
          silentChunkCount = 0;
          if (merged.length >= 6400) processFallbackSpeech(merged);
        }
      }
    };

    const connectGemini = (profileIndex) => {
      if (clientClosed) return;
      if (aiRouter.isGeminiInCooldown() || profileIndex >= GEMINI_LIVE_PROFILES.length) {
        enterFallbackMode('Gemini indisponível ou em cooldown');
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
          enterFallbackMode(reasonDesc);
          return;
        }
        if (profileIndex + 1 < GEMINI_LIVE_PROFILES.length) {
          connectGemini(profileIndex + 1);
        } else {
          aiRouter.markGeminiCooldown(60000, reasonDesc);
          enterFallbackMode(reasonDesc);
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
          if (!clientNotifiedSetup) {
            clientNotifiedSetup = true;
            sendToClient(msg);
          }
          return;
        }

        if (msg.serverContent) {
          if (msg.serverContent.inputTranscription?.text) {
            currentInputBuffer += msg.serverContent.inputTranscription.text;
          }
          if (msg.serverContent.outputTranscription?.text) {
            currentOutputBuffer += msg.serverContent.outputTranscription.text;
          }
          // Latência: fim da fala do usuário → primeiro áudio/texto do modelo.
          if (!turnLatencyLogged && lastUserAudioTs > 0) {
            const hasAudio = (msg.serverContent.modelTurn?.parts || []).some(
              (p) => p.inlineData?.data
            );
            const hasText = !!msg.serverContent.outputTranscription?.text;
            if (hasAudio || hasText) {
              turnLatencyLogged = true;
              console.log(
                `[LATENCY] fim_fala -> primeiro_audio: ${Date.now() - lastUserAudioTs}ms (voz: ${lockedVoice})`
              );
            }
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
            if (!clientClosed && !fallbackMode) connectGemini(profileIndex);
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
          if (VOICE_WHITELIST.has(v)) {
            const changed = v !== lockedVoice;
            lockedVoice = v;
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
      if (payload.includes('realtimeInput')) {
        lastUserAudioTs = Date.now();
        turnLatencyLogged = false;
      }

      if (fallbackMode) {
        try {
          const parsed = JSON.parse(payload);
          if (parsed.realtimeInput?.audio?.data) {
            handleFallbackAudioChunk(parsed.realtimeInput.audio.data);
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
      if (resumeTimer) clearTimeout(resumeTimer);
      if (fallbackAbort) {
        try { fallbackAbort.abort(); } catch { /* noop */ }
        fallbackAbort = null;
      }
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
