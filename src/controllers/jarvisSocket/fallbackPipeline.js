/**
 * Pipeline de fallback: STT (Groq) -> intents/LLM -> TTS unificado (Gemini).
 * Extraído de jarvisSocketController.js — encapsula todo o estado do modo
 * fallback para manter o controller enxuto.
 */
import { getBrasiliaNow } from '../../services/timeSyncService.js';
import { pesquisarWeb, shouldSearchWeb } from '../../services/webSearchService.js';
import { detectIntent } from '../../services/intentService.js';
import { runPython } from '../../services/pythonBridge.js';
import { computePcm16Rms } from './geminiSetup.js';

export function createFallbackPipeline({
  aiRouter,
  executeSystemTool,
  conversationHistory,
  sendToClient,
  pushHistory,
  buildFullSystemPrompt,
  speakViaGemini,
  isClientClosed,
  ensureSetupNotified,
  deactivateLive,
  onResumeLive
}) {
  let fallbackMode = false;
  let fallbackBusy = false;
  let fallbackAbort = null; // AbortController do pipeline (barge-in)
  let resumeTimer = null;

  let vadChunks = [];
  let speechActive = false;
  let silentChunkCount = 0;

  const isActive = () => fallbackMode;

  const enterFallbackMode = (reason) => {
    if (fallbackMode || isClientClosed()) return;
    fallbackMode = true;
    deactivateLive();
    console.warn(`[Núcleo] Modo fallback STT -> LLM -> TTS ativado silenciosamente (${reason}).`);

    ensureSetupNotified();

    if (resumeTimer) clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => {
      resumeTimer = null;
      if (!isClientClosed() && fallbackMode && !aiRouter.isGeminiInCooldown()) {
        console.log('[Núcleo] Tentando retomar sessão primária automaticamente...');
        fallbackMode = false;
        onResumeLive();
      }
    }, 61000);
    if (resumeTimer.unref) resumeTimer.unref();
  };

  const processFallbackSpeech = async (pcmBuffer) => {
    if (fallbackBusy || isClientClosed()) return;
    fallbackBusy = true;

    try {
      fallbackAbort = new AbortController();
      // Denoise Python (noisereduce) antes do STT: melhora a transcrição em
      // ambientes ruidosos. Se Python/deps não existirem, usa o PCM original.
      let pcmForStt = pcmBuffer;
      try {
        const denoised = await runPython(
          'audio_denoise.py',
          { pcm_b64: pcmBuffer.toString('base64'), sample_rate: 16000 },
          { timeoutMs: 30000 }
        );
        if (denoised?.ok && denoised.pcm_b64) {
          pcmForStt = Buffer.from(denoised.pcm_b64, 'base64');
        }
      } catch { /* segue com áudio original */ }
      const transcript = await aiRouter.transcribeAudioGroq(pcmForStt, 16000, fallbackAbort.signal);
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

      const { text: reply } = await aiRouter.generateFallbackReply({
        history: turnHistory,
        systemPrompt: buildFullSystemPrompt(),
        executeTool: (name, args) => executeSystemTool(name, args, conversationHistory),
        onAction: (action) => sendToClient({ jarvisAction: action }),
        abortSignal: fallbackAbort.signal
      });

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

  const handleAudioChunk = (base64Pcm) => {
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

  const abort = () => {
    if (resumeTimer) {
      clearTimeout(resumeTimer);
      resumeTimer = null;
    }
    if (fallbackAbort) {
      try { fallbackAbort.abort(); } catch { /* noop */ }
      fallbackAbort = null;
    }
  };

  return { isActive, enter: enterFallbackMode, handleAudioChunk, abort };
}
