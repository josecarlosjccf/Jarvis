import { WebSocket } from 'ws';

/**
 * Hub central de sessões ativas do J.A.R.V.I.S.
 * - clients: WebSockets conectados (recebem broadcasts de eventos).
 * - injectors: funções que recebem contexto de upload de arquivos.
 */
export function createSessionHub() {
  const clients = new Set();
  const injectors = new Set();
  const speakers = new Set();

  function send(ws, payload) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(payload));
      } catch { /* conexão caindo */ }
    }
  }

  return {
    clients,
    injectors,
    speakers,

    addClient(ws) {
      clients.add(ws);
      return () => clients.delete(ws);
    },

    addInjector(fn) {
      injectors.add(fn);
      return () => injectors.delete(fn);
    },

    addSpeaker(fn) {
      speakers.add(fn);
      return () => speakers.delete(fn);
    },

    /** Envia um evento JSON para todos os clientes conectados. */
    broadcast(payload) {
      for (const ws of clients) send(ws, payload);
    },

    /** Dispara fala prioritária na sessão ativa (Gemini Live ou fallback TTS pt-BR). */
    speakPriority(text) {
      let handled = false;
      for (const fn of speakers) {
        try {
          if (fn(text)) handled = true;
        } catch { /* sessão fechando */ }
      }
      if (!handled) {
        for (const ws of clients) send(ws, { jarvisSpeak: { text } });
      }
    },

    /** Injeta contexto de arquivos analisados em todas as sessões ativas. */
    notifyUpload(context) {
      for (const fn of injectors) {
        try {
          fn(context);
        } catch { /* sessão pode ter fechado */ }
      }
    }
  };
}
