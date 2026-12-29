import { WebSocket } from 'ws';

/**
 * Hub central de sessões ativas do J.A.R.V.I.S.
 * - clients: WebSockets conectados (recebem broadcasts de eventos).
 * - injectors: funções que recebem contexto de upload de arquivos.
 */
export function createSessionHub() {
  const clients = new Set();
  const injectors = new Set();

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

    addClient(ws) {
      clients.add(ws);
      return () => clients.delete(ws);
    },

    addInjector(fn) {
      injectors.add(fn);
      return () => injectors.delete(fn);
    },

    /** Envia um evento JSON para todos os clientes conectados. */
    broadcast(payload) {
      for (const ws of clients) send(ws, payload);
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
