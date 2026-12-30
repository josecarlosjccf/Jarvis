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

/**
 * Despachante unificado das ferramentas do sistema.
 * Recebe os controllers MVC e traduz chamadas de Tool Calling (Gemini/Groq)
 * ou de detecção de intenção (fallback) para as ações de domínio.
 */
export function createToolExecutor({
  workspace,
  memory,
  hardware,
  systemController,
  weatherController,
  timerController,
  documentController
}) {
  return async function executeSystemTool(name, args = {}, sessionHistory = null) {
    switch (name) {
      /* ---------- Núcleo existente ---------- */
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

      /* ---------- Workspace / documentos ---------- */
      case 'create_document':
        return await documentController.criarDocumento({
          filename: args.filename,
          content: args.content,
          folder: args.folder
        });
      case 'criar_documento':
        return await documentController.criarDocumento(args);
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

      /* ---------- Sistema operacional ---------- */
      case 'abrir_aplicativo_ou_site':
      case 'open_app_or_site':
        return await systemController.abrirAplicativoOuSite(args);
      case 'tirar_print':
      case 'take_screenshot':
        return await systemController.tirarPrint();
      case 'consultar_clima':
      case 'get_weather':
        return await weatherController.consultarClima(args);
      case 'criar_timer':
      case 'create_timer':
        return await timerController.criarTimer(args);
      case 'listar_timers':
      case 'list_timers':
        return await timerController.listarTimers();
      case 'cancelar_timer':
      case 'cancel_timer':
        return await timerController.cancelarTimer(args);
      case 'ler_clipboard':
      case 'read_clipboard':
        return await systemController.lerClipboard();
      case 'escrever_clipboard':
      case 'write_clipboard':
        return await systemController.escreverClipboard(args);
      case 'status_bateria':
      case 'battery_status':
        return await systemController.statusBateria();
      case 'status_rede':
      case 'network_status':
        return await systemController.statusRede();
      case 'teste_ping':
      case 'ping_test':
        return await systemController.testePing(args);
      case 'status_hardware':
      case 'hardware_status': {
        const h = await hardware.getStatusSummary();
        const gpuTxt = h.gpuAvailable
          ? `, GPU ${h.gpu}%${h.gpuTemp !== null ? ` a ${h.gpuTemp}°C` : ''}`
          : '';
        return {
          success: true,
          action: 'status_hardware',
          message: `CPU ${h.cpu}%, RAM ${h.ramUsedGB}/${h.ramTotalGB} GB (${h.ramPercent}%)${gpuTxt}, uptime ${h.uptime}.`,
          ...h
        };
      }
      case 'bloquear_tela':
      case 'lock_screen':
        return await systemController.bloquearTela();
      case 'controlar_volume':
      case 'set_volume':
        return await systemController.controlarVolume(args);
      case 'controlar_brilho':
      case 'set_brightness':
        return await systemController.controlarBrilho(args);
      case 'apagar_arquivo_pessoal':
        return await systemController.solicitarExclusaoPessoal(args);
      case 'esvaziar_lixeira':
        return await systemController.solicitarEsvaziarLixeira();
      case 'confirmar_acao_pendente':
        return await systemController.confirmarAcaoPendente(args);
      case 'controlar_janela':
        return await systemController.controlarJanela(args);
      case 'nova_guia_navegador':
        return await systemController.novaGuiaNavegador(args);

      default:
        throw new Error(`Ferramenta desconhecida: ${name}`);
    }
  };
}
