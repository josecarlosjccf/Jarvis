import { getBrasiliaNow } from '../services/timeSyncService.js';
import { pesquisarWeb, lerPaginaWeb } from '../services/webSearchService.js';
import { calcularExpressao } from '../services/calcService.js';
import { runPython } from '../services/pythonBridge.js';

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
  documentController,
  notes,
  aiRouter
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

      /* ---------- Microfuncionalidades ---------- */
      case 'calcular': {
        const expr = args.expressao ?? args.expr ?? args.conta ?? args.query;
        const exprStr = String(expr ?? '');
        // Cálculos complexos (funções, constantes, letras) vão para o motor
        // Python dedicado (calc_engine.py, AST-safe). Aritmética pura usa o
        // avaliador JS síncrono — mais rápido. Fallback cruzado nos dois.
        const isComplex = /[a-zA-Z]/.test(exprStr);
        const pyFirst = isComplex;
        const tryPython = async () => {
          const py = await runPython('calc_engine.py', { expr: exprStr }, { timeoutMs: 15000 });
          if (py?.ok && typeof py.result === 'number') {
            return {
              success: true,
              action: 'calcular',
              expression: exprStr,
              result: py.result,
              message: `${exprStr} = ${py.result}`,
              engine: 'python'
            };
          }
          return null;
        };
        const tryJs = () => {
          try {
            const r = calcularExpressao(expr);
            return {
              success: true,
              action: 'calcular',
              expression: exprStr,
              result: r,
              message: `${exprStr} = ${r}`,
              engine: 'js'
            };
          } catch {
            return null;
          }
        };
        const first = pyFirst ? await tryPython() : tryJs();
        if (first) return first;
        const second = pyFirst ? tryJs() : await tryPython();
        if (second) return second;
        throw new Error(`Não foi possível calcular: ${exprStr}`);
      }

      case 'hora_em': {
        const FUSOS = {
          'toquio': 'Asia/Tokyo', 'tóquio': 'Asia/Tokyo', 'japao': 'Asia/Tokyo', 'japão': 'Asia/Tokyo',
          'londres': 'Europe/London', 'inglaterra': 'Europe/London', 'reino unido': 'Europe/London',
          'nova york': 'America/New_York', 'nueva york': 'America/New_York', 'eua': 'America/New_York',
          'estados unidos': 'America/New_York', 'miami': 'America/New_York', 'los angeles': 'America/Los_Angeles',
          'lisboa': 'Europe/Lisbon', 'portugal': 'Europe/Lisbon',
          'berlim': 'Europe/Berlin', 'alemania': 'Europe/Berlin', 'franca': 'Europe/Paris', 'paris': 'Europe/Paris',
          'madri': 'Europe/Madrid', 'espanha': 'Europe/Madrid', 'roma': 'Europe/Rome', 'italia': 'Europe/Rome',
          'moscou': 'Europe/Moscow', 'russia': 'Europe/Moscow',
          'dubai': 'Asia/Dubai', 'emirados': 'Asia/Dubai', 'sydney': 'Australia/Sydney', 'australia': 'Australia/Sydney',
          'argentina': 'America/Argentina/Buenos_Aires', 'buenos aires': 'America/Argentina/Buenos_Aires',
          'chile': 'America/Santiago', 'santiago': 'America/Santiago', 'colombia': 'America/Bogota', 'bogota': 'America/Bogota',
          'mexico': 'America/Mexico_City', 'cidade do mexico': 'America/Mexico_City',
          'india': 'Asia/Kolkata', 'pequim': 'Asia/Shanghai', 'china': 'Asia/Shanghai',
          'coreia': 'Asia/Seoul', 'seul': 'Asia/Seoul', 'africa do sul': 'Africa/Johannesburg', 'joanesburgo': 'Africa/Johannesburg'
        };
        const raw = String(args.fuso ?? args.timezone ?? args.cidade ?? args.cidade ?? '').trim();
        const tz = FUSOS[raw.toLowerCase()] || (/^[A-Za-z_]+\/[A-Za-z_]+$/.test(raw) ? raw : null);
        if (!tz) {
          return { success: false, action: 'hora_em', error: `Fuso "${raw}" não reconhecido.` };
        }
        const now = new Date();
        const fmt = new Intl.DateTimeFormat('pt-BR', {
          timeZone: tz, weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
          hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
        });
        const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
        const hora = `${parts.hour}:${parts.minute}:${parts.second}`;
        return {
          success: true,
          action: 'hora_em',
          timezone: tz,
          local: `${parts.weekday}, ${parts.day}/${parts.month}/${parts.year} — ${hora}`,
          message: `Agora são ${hora} em ${raw}.`
        };
      }

      case 'aleatorio': {
        const tipo = String(args.tipo ?? args.type ?? 'dado').toLowerCase();
        if (tipo === 'moeda' || tipo === 'coin' || tipo === 'cara ou coroa') {
          const r = Math.random() < 0.5 ? 'cara' : 'coroa';
          return { success: true, action: 'aleatorio', result: r, message: `Deu ${r}.` };
        }
        if (tipo === 'numero' || tipo === 'número' || tipo === 'number') {
          const min = Number.isFinite(Number(args.min)) ? Number(args.min) : 1;
          const max = Number.isFinite(Number(args.max)) ? Number(args.max) : 100;
          if (max <= min) return { success: false, action: 'aleatorio', error: 'Máximo deve ser maior que mínimo.' };
          const r = Math.floor(Math.random() * (max - min + 1)) + min;
          return { success: true, action: 'aleatorio', result: r, message: `Sorteei o número ${r}.` };
        }
        const faces = Number.isFinite(Number(args.faces)) ? Math.min(20, Math.max(2, Math.round(Number(args.faces)))) : 6;
        const r = Math.floor(Math.random() * faces) + 1;
        return { success: true, action: 'aleatorio', result: r, faces, message: `O dado de ${faces} lados deu ${r}.` };
      }

      case 'frase_do_dia': {
        const FRASES = [
          'O sucesso é a soma de pequenos esforços repetidos dia após dia.',
          'A disciplina é a ponte entre metas e conquistas.',
          'Não conte os dias, faça os dias contarem.',
          'A melhor hora para começar foi ontem. A segunda melhor é agora.',
          'Grandes coisas nunca vêm de zonas de conforto.',
          'O futuro pertence àqueles que acreditam na beleza dos seus sonhos.',
          'Cada novo dia é uma nova oportunidade de recomeçar.',
          'A persistência vence o talento quando o talento não persiste.',
          'Invista em si mesmo. É o melhor investimento que você pode fazer.',
          'O obstáculo é o caminho: o que parece barreira é, na verdade, passagem.',
          'Faça hoje o que os outros não querem, viva amanhã o que os outros não podem.',
          'A sorte favorece a mente preparada.',
          'Não se limite. Muitos sonham, poucos agem.',
          'A única forma de fazer um ótimo trabalho é amar o que você faz.',
          'O tempo é o ativo mais valioso. Gaste-o bem.'
        ];
        const frase = FRASES[Math.floor(Math.random() * FRASES.length)];
        return { success: true, action: 'frase_do_dia', frase, message: frase };
      }

      case 'acao_sistema':
        return await systemController.acaoSistema(args);

      case 'gerar_qrcode':
      case 'qrcode':
      case 'qr_code':
      case 'generate_qr':
        return await systemController.gerarQrCode(args);

      case 'pressionar_atalho':
      case 'tecla_atalho':
      case 'atalho_teclado':
      case 'press_keys':
      case 'send_keys':
        return await systemController.pressionarAtalho(args);

      /* ---------- Notas rápidas ---------- */
      case 'notas_rapidas': {
        const acao = String(args.acao ?? args.action ?? 'adicionar').toLowerCase();
        if (acao === 'listar' || acao === 'list' || acao === 'ver') {
          const list = notes.list();
          const preview = list.slice(0, 10).map((n, i) => `${i + 1}. ${n.text}`).join(' | ');
          return {
            success: true,
            action: 'notas_rapidas',
            notes: list,
            message: list.length
              ? `${list.length} nota(s) salva(s): ${preview}${list.length > 10 ? '…' : ''}`
              : 'Nenhuma nota salva no momento.'
          };
        }
        if (acao === 'apagar' || acao === 'remover' || acao === 'delete' || acao === 'excluir') {
          const removed = notes.remove(args.id ?? args.indice ?? args.index ?? args.texto ?? args.nota);
          return {
            success: true,
            action: 'notas_rapidas',
            message: `Nota removida: "${removed.text}".`
          };
        }
        const note = notes.add(args.texto ?? args.nota ?? args.lembrete ?? args.conteudo ?? args.content);
        return {
          success: true,
          action: 'notas_rapidas',
          note,
          message: `Nota salva: "${note.text}".`
        };
      }

      /* ---------- Buscar arquivo pessoal ---------- */
      case 'buscar_arquivo':
      case 'search_file':
        return await systemController.buscarArquivo(args);

      /* ---------- Processar clipboard (traduzir/corrigir) ---------- */
      case 'processar_clipboard': {
        const acao = String(args.acao ?? args.action ?? 'traduzir').toLowerCase();
        const clip = await systemController.lerClipboard();
        const original = String(args.texto ?? args.text ?? clip.text ?? '').trim();
        if (!original) {
          return { success: false, action: 'processar_clipboard', error: 'Área de transferência vazia.' };
        }
        const idioma = String(args.idioma ?? args.language ?? 'inglês').trim();
        const isGrammar = acao === 'corrigir' || acao === 'corrigir_texto' || acao === 'grammar';

        // Tradução offline primeiro (Argos Translate via Python): instantânea,
        // sem API. Se o par de idiomas não estiver instalado, cai no LLM.
        if (!isGrammar) {
          const py = await runPython(
            'translate_offline.py',
            { text: original, target: idioma, source: 'pt' },
            { timeoutMs: 20000 }
          );
          if (py?.ok && py.translated) {
            const finalText = String(py.translated).trim();
            await systemController.escreverClipboard({ texto: finalText });
            return {
              success: true,
              action: 'processar_clipboard',
              original,
              processed: finalText,
              engine: 'argos-offline',
              message: `Traduzido para ${idioma}: "${finalText.slice(0, 200)}" — já copiado.`
            };
          }
        }

        const instrucao =
          isGrammar
            ? `Corrija a ortografia e a gramática do texto a seguir, mantendo o idioma original. Responda APENAS com o texto corrigido, sem explicações.\n\n${original}`
            : `Traduza o texto a seguir para ${idioma}. Responda APENAS com a tradução, sem explicações.\n\n${original}`;
        const { text: processed } = await aiRouter.generateFallbackReply({
          history: [{ role: 'user', content: instrucao }],
          systemPrompt: 'Você é um utilitário de texto. Responda apenas com o resultado pedido, sem comentários.',
          executeTool: null,
          onAction: null
        });
        const finalText = (processed || original).trim();
        await systemController.escreverClipboard({ texto: finalText });
        return {
          success: true,
          action: 'processar_clipboard',
          original,
          processed: finalText,
          message: `${acao === 'corrigir' || acao === 'corrigir_texto' || acao === 'grammar' ? 'Texto corrigido' : `Traduzido para ${idioma}`}: "${finalText.slice(0, 200)}" — já copiado.`
        };
      }

      /* ---------- Acesso global a arquivos (com blacklist) ---------- */
      case 'listar_arquivos':
        return await systemController.listarArquivosGlobais(args);
      case 'criar_arquivo':
        return await systemController.criarArquivoGlobal(args);
      case 'excluir_arquivo':
        return await systemController.excluirArquivoGlobal(args);
      case 'mover_arquivo':
        return await systemController.moverOuCopiarArquivo({ ...args, modo: 'mover' });
      case 'copiar_arquivo':
        return await systemController.moverOuCopiarArquivo({ ...args, modo: 'copiar' });

      default:
        throw new Error(`Ferramenta desconhecida: ${name}`);
    }
  };
}
