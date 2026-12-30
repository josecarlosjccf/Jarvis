import { JARVIS_SYSTEM_PROMPT, JARVIS_TOOLS_OPENAI } from '../config/jarvisPrompt.js';
import { httpAgent } from './httpDispatcher.js';

const GROQ_STT_MODELS = ['whisper-large-v3-turbo', 'whisper-large-v3'];

const GROQ_CHAT_MODELS = [
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-20b',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant'
];

const HF_CHAT_MODELS = [
  'Qwen/Qwen2.5-72B-Instruct',
  'meta-llama/Llama-3.3-70B-Instruct',
  'mistralai/Mistral-7B-Instruct-v0.3'
];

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
      temperature: 0.4,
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
}
