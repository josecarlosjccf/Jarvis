import { getBrasiliaNow } from '../services/timeSyncService.js';
import { pesquisarWeb, lerPaginaWeb } from '../services/webSearchService.js';

function filterSessionHistoryByTopic(sessionHistory, topic) {
  if (!Array.isArray(sessionHistory) || !topic) return;
  const q = String(topic).toLowerCase();
  for (let i = sessionHistory.length - 1; i >= 0; i--) {
    if ((sessionHistory[i].content || '').toLowerCase().includes(q)) {
      sessionHistory.splice(i, 1);
    }
  }
}

export function createToolExecutor({ workspace, memory }) {
  return async function executeSystemTool(name, args = {}, sessionHistory = null) {
    switch (name) {
      case 'obter_data_hora': {
        const now = getBrasiliaNow();
        return {
          success: true,
          action: 'obter_data_hora',
          ...now,
          message: `${now.weekday}, ${now.dateStr}, ${now.timeWithSeconds} (${now.period}, Brasília UTC-3).`
        };
      }
      case 'pesquisar_web':
        return await pesquisarWeb(args.query);
      case 'ler_pagina_web':
        return await lerPaginaWeb(args.url);
      case 'forget_memory': {
        const res = memory.forgetMemory(args.topic);
        filterSessionHistoryByTopic(sessionHistory, args.topic);
        return res;
      }
      case 'clear_all_memory': {
        const res = memory.clearAllMemory();
        if (Array.isArray(sessionHistory)) sessionHistory.length = 0;
        return res;
      }
      case 'create_document':
        return workspace.createDocument(args);
      case 'create_folder':
        return workspace.createFolder(args.folder_path || args.folder || args.name);
      case 'list_files':
        return workspace.listFiles(args.folder || '');
      case 'read_document':
        return workspace.readDocument(args.filepath || args.filename || args.path);
      case 'append_to_document':
        return workspace.appendToDocument(args);
      case 'delete_item':
        return workspace.deleteItem({
          targetPath: args.target_path || args.filepath || args.path || args.folder_path,
          authorized: args.authorized
        });
      case 'clear_workspace':
        return workspace.clearWorkspace({ authorized: args.authorized });
      default:
        throw new Error(`Ferramenta desconhecida: ${name}`);
    }
  };
}
