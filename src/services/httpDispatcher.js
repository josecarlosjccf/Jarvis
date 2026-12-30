import { Agent } from 'undici';

/**
 * Agente HTTP keep-alive compartilhado para todas as chamadas fetch do backend
 * (Open-Meteo, DuckDuckGo, Groq, Hugging Face). Reutiliza conexões TCP/TLS,
 * reduzindo latência de handshake em requisições repetidas.
 */
export const httpAgent = new Agent({
  keepAliveTimeout: 30_000,
  keepAliveMaxTimeout: 60_000,
  connections: 16,
  pipelining: 1
});
