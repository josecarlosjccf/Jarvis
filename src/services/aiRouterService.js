import { JARVIS_SYSTEM_PROMPT, JARVIS_TOOLS_OPENAI } from '../config/jarvisPrompt.js';
import { httpAgent } from './httpDispatcher.js';

const GROQ_STT_MODELS = ['whisper-large-v3-turbo', 'whisper-large-v3'];

const GROQ_CHAT_MODELS = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'qwen/qwen3-32b',
  'qwen/qwen3.8-27b'
];

const HF_CHAT_MODELS = [
  'Qwen/Qwen2.5-72B-Instruct',
  'meta-llama/Llama-3.3-70B-Instruct',
  'mistralai/Mistral-7B-Instruct-v0.3'
];

// TTS unificado: apenas Gemini 3.1 Flash (Charon/Aoede). Groq/HF nunca geram áudio.
const GEMINI_TTS_MODELS = [
  'gemini-3.1-flash-tts-preview',
  'gemini-2.5-flash-preview-tts',
  'gemini-2.5-pro-preview-tts'
];
const TTS_VOICE_WHITELIST = new Set(['Charon', 'Aoede']);

/** Limpa markdown, URLs e emojis para fala natural. */
export function normalizeSpeechText(raw) {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' link ')
    .replace(/[*_~#>]+/g, ' ')
    .replace(/^\s*[-•]\s+/gm, ' ')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Quebra texto normalizado em frases curtas para first-byte de áudio rápido. */
export function splitSpeechChunks(text, maxLen = 200) {
  const sentences = String(text || '').match(/[^.!?…]+[.!?…]+["'”’)]?\s*|[^.!?…]+$/g) || [];
  const chunks = [];
  let buf = '';
  for (const s of sentences) {
    const piece = s.trim();
    if (!piece) continue;
    if (buf && (buf.length + piece.length) > maxLen) {
      chunks.push(buf);
      buf = piece;
    } else {
      buf = buf ? `${buf} ${piece}` : piece;
    }
    while (buf.length > maxLen) {
      chunks.push(buf.slice(0, maxLen));
      buf = buf.slice(maxLen).trim();
    }
  }
  if (buf) chunks.push(buf);
  return chunks.filter(Boolean);
}

export function encodePcm16ToWav(pcmBuffer, sampleRate = 16000) {
  const dataSize = pcmBuffer.length;
  const wavBuffer = Buffer.alloc(44 + dataSize);

  wavBuffer.write('RIFF', 0);
  wavBuffer.writeUInt32LE(36 + dataSize, 4);
  wavBuffer.write('WAVE', 8);
  wavBuffer.write('fmt ', 12);
  wavBuffer.writeUInt32LE(16, 16);
  wavBuffer.writeUInt16LE(1, 20);
  wavBuffer.writeUInt16LE(1, 22);
  wavBuffer.writeUInt32LE(sampleRate, 24);
  wavBuffer.writeUInt32LE(sampleRate * 2, 28);
  wavBuffer.writeUInt16LE(2, 32);
  wavBuffer.writeUInt16LE(16, 34);
  wavBuffer.write('data', 36);
  wavBuffer.writeUInt32LE(dataSize, 40);
  pcmBuffer.copy(wavBuffer, 44);

  return wavBuffer;
}

export class AiRouterService {
  constructor({ geminiApiKey, groqApiKey, hfApiKey }) {
    this.geminiApiKey = geminiApiKey;
    this.groqApiKey = groqApiKey;
    this.hfApiKey = hfApiKey;
    this.cooldowns = new Map();
    this.geminiLiveCooldownUntil = 0;
  }

  markGeminiCooldown(ms = 60000, reason = '') {
    this.geminiLiveCooldownUntil = Date.now() + ms;
    console.warn(`[Núcleo] Gemini Live em cooldown por ${Math.round(ms / 1000)}s (${reason}).`);
  }

  isGeminiInCooldown() {
    return Date.now() < this.geminiLiveCooldownUntil;
  }

  isModelInCooldown(key) {
    return Date.now() < (this.cooldowns.get(key) || 0);
  }

  setModelCooldown(key, ms) {
    this.cooldowns.set(key, Date.now() + ms);
  }

  async transcribeAudioGroq(pcmBuffer, sampleRate = 16000, abortSignal = null) {
    if (!this.groqApiKey) {
      throw new Error('Chave Groq não configurada para STT.');
    }

    const wavBuffer = encodePcm16ToWav(pcmBuffer, sampleRate);

    for (const model of GROQ_STT_MODELS) {
      if (this.isModelInCooldown(`groq-stt:${model}`)) continue;

      const form = new FormData();
      form.append('file', new Blob([wavBuffer], { type: 'audio/wav' }), 'audio.wav');
      form.append('model', model);
      form.append('language', 'pt');
      form.append('temperature', '0');

      try {
        const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.groqApiKey}`, Connection: 'keep-alive' },
          body: form,
          dispatcher: httpAgent,
          signal: abortSignal
            ? AbortSignal.any([abortSignal, AbortSignal.timeout(6000)])
            : AbortSignal.timeout(6000)
        });

        if (res.status === 429) {
          this.setModelCooldown(`groq-stt:${model}`, 60000);
          continue;
        }
        if (!res.ok) {
          this.setModelCooldown(`groq-stt:${model}`, 60000);
          continue;
        }

        const data = await res.json();
        const text = (data.text || '').trim();
        console.log(`[STT] Transcrito via Groq (${model}): "${text}"`);
        return text;
      } catch (err) {
        console.warn(`[STT] Falha em Groq ${model}: ${err.message}`);
      }
    }

    throw new Error('Todos os modelos STT do Groq falharam.');
  }

  async callOpenAiCompatible({ url, apiKey, model, messages, tools, cooldownPrefix, systemPrompt, abortSignal = null }) {
    const body = {
      model,
      messages: [{ role: 'system', content: systemPrompt || JARVIS_SYSTEM_PROMPT }, ...messages],
      temperature: 0.3,
      max_tokens: 450
    };
    if (tools && tools.length > 0) {
      body.tools = tools;
      body.tool_choice = 'auto';
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Connection: 'keep-alive'
      },
      body: JSON.stringify(body),
      dispatcher: httpAgent,
      signal: abortSignal
        ? AbortSignal.any([abortSignal, AbortSignal.timeout(8000)])
        : AbortSignal.timeout(8000)
    });

    if (res.status === 429) {
      this.setModelCooldown(`${cooldownPrefix}:${model}`, 60000);
      throw new Error(`HTTP 429 (${model})`);
    }
    if (res.status === 402 || res.status === 404) {
      this.setModelCooldown(`${cooldownPrefix}:${model}`, 300000);
      const txt = await res.text();
      throw new Error(`HTTP ${res.status} (${model}): ${txt.slice(0, 120)}`);
    }
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`HTTP ${res.status} (${model}): ${txt.slice(0, 160)}`);
    }

    return res.json();
  }

  async runChatWithTools({ url, apiKey, model, history, executeTool, onAction, cooldownPrefix, allowTools, systemPrompt, abortSignal = null }) {
    const workingMessages = [...history];

    for (let step = 0; step < 3; step++) {
      const data = await this.callOpenAiCompatible({
        url,
        apiKey,
        model,
        messages: workingMessages,
        tools: allowTools ? JARVIS_TOOLS_OPENAI : undefined,
        cooldownPrefix,
        systemPrompt,
        abortSignal
      });

      const choice = data.choices?.[0]?.message;
      if (!choice) throw new Error('Resposta vazia do modelo.');

      if (choice.tool_calls && choice.tool_calls.length > 0 && executeTool) {
        workingMessages.push(choice);
        for (const call of choice.tool_calls) {
          const fnName = call.function?.name;
          let fnArgs = {};
          try {
            fnArgs = call.function?.arguments ? JSON.parse(call.function.arguments) : {};
          } catch {
            fnArgs = {};
          }

          let result;
          try {
            result = await executeTool(fnName, fnArgs);
          } catch (err) {
            result = { success: false, error: err.message };
          }

          if (onAction) {
            onAction({
              id: call.id,
              tool: fnName,
              args: fnArgs,
              result,
              timestamp: new Date().toISOString()
            });
          }

          workingMessages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: JSON.stringify(result)
          });
        }
        continue;
      }

      const text = (choice.content || '').trim();
      if (!text) throw new Error('Conteúdo de resposta vazio.');
      return text;
    }

    throw new Error('Limite de iterações de ferramentas atingido.');
  }

  async generateFallbackReply({ history, executeTool, onAction, systemPrompt, abortSignal = null }) {
    if (this.groqApiKey) {
      for (const model of GROQ_CHAT_MODELS) {
        if (this.isModelInCooldown(`groq:${model}`)) continue;
        try {
          const text = await this.runChatWithTools({
            url: 'https://api.groq.com/openai/v1/chat/completions',
            apiKey: this.groqApiKey,
            model,
            history,
            executeTool,
            onAction,
            cooldownPrefix: 'groq',
            allowTools: true,
            systemPrompt,
            abortSignal
          });
          console.log(`[Núcleo] Resposta gerada via Groq (${model})`);
          return { text, provider: 'groq', model };
        } catch (err) {
          console.warn(`[Núcleo] Groq ${model} indisponível: ${err.message}`);
        }
      }
    }

    if (this.hfApiKey) {
      for (const model of HF_CHAT_MODELS) {
        if (this.isModelInCooldown(`hf:${model}`)) continue;
        try {
          const text = await this.runChatWithTools({
            url: 'https://router.huggingface.co/v1/chat/completions',
            apiKey: this.hfApiKey,
            model,
            history,
            executeTool,
            onAction,
            cooldownPrefix: 'hf',
            allowTools: false,
            systemPrompt,
            abortSignal
          });
          console.log(`[Núcleo] Resposta gerada via Hugging Face (${model})`);
          return { text, provider: 'huggingface', model };
        } catch (err) {
          console.warn(`[Núcleo] Hugging Face ${model} indisponível: ${err.message}`);
        }
      }
    }

    throw new Error('Todos os provedores de fallback estão temporariamente indisponíveis.');
  }

  /**
   * Geração de texto puro (sem tools) para tarefas de backend — ex.:
   * redigir conteúdo completo de documentos. Gemini texto primeiro
   * (maxOutputTokens alto), fallback para a cadeia Groq/HF.
   */
  async generatePlainText(prompt, { systemPrompt = '', maxTokens = 8192, timeoutMs = 90000 } = {}) {
    const models = ['gemini-2.5-flash', 'gemini-2.5-pro'];
    if (this.geminiApiKey) {
      for (const model of models) {
        if (this.isModelInCooldown(`gemini-text:${model}`)) continue;
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.geminiApiKey}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                systemInstruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { maxOutputTokens: maxTokens, temperature: 0.7 }
              }),
              dispatcher: httpAgent,
              signal: AbortSignal.timeout(timeoutMs)
            }
          );
          if (!res.ok) {
            const txt = await res.text();
            // 503 = alta demanda temporária: espera e tenta o mesmo modelo 1x
            // antes de descartar — spikes passam em segundos.
            if (res.status === 503) {
              await new Promise((r) => setTimeout(r, 2500));
              const retry = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.geminiApiKey}`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    systemInstruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: { maxOutputTokens: maxTokens, temperature: 0.7 }
                  }),
                  dispatcher: httpAgent,
                  signal: AbortSignal.timeout(timeoutMs)
                }
              );
              if (retry.ok) {
                const rdata = await retry.json();
                const rtext = (rdata.candidates?.[0]?.content?.parts || [])
                  .map((p) => p.text || '').join('').trim();
                if (rtext) {
                  console.log(`[Núcleo] Texto gerado via Gemini (${model}, retry 503)`);
                  return { text: rtext, provider: 'gemini', model };
                }
              }
            }
            throw new Error(`HTTP ${res.status}: ${txt.slice(0, 120)}`);
          }
          const data = await res.json();
          const text = (data.candidates?.[0]?.content?.parts || [])
            .map((p) => p.text || '')
            .join('')
            .trim();
          if (!text) throw new Error('Resposta vazia do Gemini texto.');
          console.log(`[Núcleo] Texto gerado via Gemini (${model})`);
          return { text, provider: 'gemini', model };
        } catch (err) {
          console.warn(`[Núcleo] Gemini texto ${model} falhou: ${err.message}`);
          this.setModelCooldown(`gemini-text:${model}`, 30000);
        }
      }
    }
    // Fallback: cadeia Groq -> Hugging Face (sem tools)
    const { text } = await this.generateFallbackReply({
      history: [{ role: 'user', content: prompt }],
      systemPrompt,
      executeTool: null,
      onAction: null
    });
    return { text, provider: 'fallback' };
  }

  /**
   * Síntese unificada via Gemini TTS (generateContent REST).
   * Yields áudio PCM 24kHz base64 por frase — first-byte rápido.
   * Apenas vozes Charon/Aoede são aceitas.
   */
  async *synthesizeSpeechStream(rawText, voiceName = 'Charon', abortSignal = null) {
    if (!this.geminiApiKey) return;
    const voice = TTS_VOICE_WHITELIST.has(voiceName) ? voiceName : 'Charon';
    const chunks = splitSpeechChunks(normalizeSpeechText(rawText));
    if (chunks.length === 0) return;

    if (!this.ttsModel || this.isModelInCooldown(`gemini-tts:${this.ttsModel}`)) {
      this.ttsModel = GEMINI_TTS_MODELS.find((m) => !this.isModelInCooldown(`gemini-tts:${m}`)) || null;
    }
    if (!this.ttsModel) return;

    for (const text of chunks) {
      if (abortSignal?.aborted) return;
      let data;
      try {
        data = await this.#ttsGenerate(this.ttsModel, text, voice, abortSignal);
      } catch (err) {
        if (err?.name === 'AbortError' || abortSignal?.aborted) return;
        console.warn(`[TTS] ${this.ttsModel} falhou: ${err.message}`);
        this.setModelCooldown(`gemini-tts:${this.ttsModel}`, 60000);
        this.ttsModel = GEMINI_TTS_MODELS.find((m) => !this.isModelInCooldown(`gemini-tts:${m}`)) || null;
        if (!this.ttsModel) return;
        try {
          data = await this.#ttsGenerate(this.ttsModel, text, voice, abortSignal);
        } catch (err2) {
          if (err2?.name === 'AbortError' || abortSignal?.aborted) return;
          console.warn(`[TTS] ${this.ttsModel} falhou: ${err2.message}`);
          this.setModelCooldown(`gemini-tts:${this.ttsModel}`, 60000);
          this.ttsModel = null;
          return;
        }
      }
      for (const part of data.candidates?.[0]?.content?.parts || []) {
        const b64 = part.inlineData?.data;
        if (b64) yield b64;
      }
    }
  }

  async #ttsGenerate(model, text, voice, abortSignal) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.geminiApiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Connection: 'keep-alive' },
        body: JSON.stringify({
          contents: [{ parts: [{ text }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } }
            }
          }
        }),
        dispatcher: httpAgent,
        signal: abortSignal
          ? AbortSignal.any([abortSignal, AbortSignal.timeout(9000)])
          : AbortSignal.timeout(9000)
      }
    );
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`HTTP ${res.status}: ${txt.slice(0, 120)}`);
    }
    return res.json();
  }
}
