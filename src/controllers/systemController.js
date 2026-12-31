import { describeOpenTarget } from '../services/intentService.js';

function ok(action, message, extra = {}) {
  return { success: true, action, message, ...extra };
}

function fail(action, err) {
  return { success: false, action, error: err.message || String(err) };
}

/**
 * Controller de controle do sistema operacional (sites, apps, print,
 * bateria, clipboard, bloqueio de tela).
 * Orquestra o SystemControlModel e devolve resultados prontos para voz/UI.
 */
export function createSystemController({ systemModel, workspaceDir, serverDir }) {
  let pendingConfirmation = null;
  // Cache TTL 5s para consultas de status (evita spawn de processos em rajada).
  const statusCache = new Map();
  const STATUS_TTL_MS = 5000;
  const cachedStatus = async (key, fn) => {
    const hit = statusCache.get(key);
    if (hit && Date.now() - hit.ts < STATUS_TTL_MS) return hit.data;
    const data = await fn();
    statusCache.set(key, { ts: Date.now(), data });
    return data;
  };

  return {
    async abrirAplicativoOuSite(args = {}) {
      try {
        const alvo = String(args.alvo || args.alvo || args.nome || args.site || '').trim();
        const result = await systemModel.openAppOrSite(alvo, { workspaceDir, serverDir });
        const descricao = describeOpenTarget(alvo);
        const BROWSER_LABEL = { brave: 'Brave', chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox' };
        const kindLabel = result.kind === 'site' || result.kind === 'url' || result.kind === 'browser' || result.kind === 'search'
          ? `no ${BROWSER_LABEL[result.browser] || 'navegador'}`
          : '';
        return ok(
          'abrir_aplicativo_ou_site',
          `Abrindo ${descricao} ${kindLabel}.`.replace(/\s+/g, ' ').trim(),
          { target: alvo, kind: result.kind, openedWith: result.openedWith, url: result.url }
        );
      } catch (err) {
        return fail('abrir_aplicativo_ou_site', err);
      }
    },

    async tirarPrint() {
      try {
        const shot = await systemModel.takeScreenshot();
        return ok(
          'tirar_print',
          `Print salvo em ${shot.filename}, senhor.`,
          { path: shot.path, filename: shot.filename, dir: shot.dir }
        );
      } catch (err) {
        return fail('tirar_print', err);
      }
    },

    async statusBateria() {
      try {
        const bat = await cachedStatus('bateria', () => systemModel.getBattery());
        if (!bat) {
          return ok('status_bateria', 'Este equipamento não possui bateria interna.', { hasBattery: false });
        }
        const plugTxt = bat.plugged ? 'na tomada' : 'fora da tomada';
        const chargeTxt = bat.charging ? ', carregando' : '';
        return ok(
          'status_bateria',
          `Bateria em ${bat.percent}%, ${plugTxt}${chargeTxt}.`,
          { percent: bat.percent, plugged: bat.plugged, charging: bat.charging }
        );
      } catch (err) {
        return fail('status_bateria', err);
      }
    },

    async testePing(args = {}) {
      try {
        const alvo = String(args.target ?? args.alvo ?? args.host ?? '1.1.1.1').trim() || '1.1.1.1';
        const r = await systemModel.pingTest(alvo);
        if (!r.online) {
          return ok('teste_ping', `Sem resposta de ${r.target}, senhor. 100% de perda.`, r);
        }
        const avgTxt = r.avgMs !== null ? `${r.avgMs}ms de média` : 'latência variável';
        const lossTxt = r.lossPercent > 0 ? `, ${r.lossPercent}% de perda` : ', sem perda';
        return ok(
          'teste_ping',
          `Ping para ${r.target}: ${avgTxt}${lossTxt}, senhor.`,
          r
        );
      } catch (err) {
        return fail('teste_ping', err);
      }
    },

    async statusRede() {
      try {
        const net = await cachedStatus('rede', () => systemModel.getNetworkStatus());
        if (!net.online) {
          return ok('status_rede', 'Sem conexão com a internet no momento, senhor.', { ...net });
        }
        const meio = net.medium === 'wifi' ? 'Wi-Fi' : net.medium === 'cabo' ? 'cabo de rede' : 'rede';
        const ssidTxt = net.ssid ? ` "${net.ssid}"` : '';
        const ipTxt = net.ip ? `, IP ${net.ip}` : '';
        return ok(
          'status_rede',
          `Conectado via ${meio}${ssidTxt}${ipTxt}, senhor.`,
          { ...net }
        );
      } catch (err) {
        return fail('status_rede', err);
      }
    },

    async lerClipboard() {
      try {
        const { text } = await systemModel.readClipboard();
        const preview = String(text || '').slice(0, 300);
        return ok(
          'ler_clipboard',
          text ? `A área de transferência contém: "${preview}"` : 'A área de transferência está vazia.',
          { text }
        );
      } catch (err) {
        return fail('ler_clipboard', err);
      }
    },

    async escreverClipboard(args = {}) {
      try {
        const texto = String(args.texto ?? args.text ?? args.conteudo ?? '').trim();
        if (!texto) throw new Error('Informe o texto a copiar.');
        await systemModel.writeClipboard(texto);
        return ok('escrever_clipboard', 'Copiado para a área de transferência.', { copied: true });
      } catch (err) {
        return fail('escrever_clipboard', err);
      }
    },

    async bloquearTela() {
      try {
        await systemModel.lockScreen();
        return ok('bloquear_tela', 'Tela bloqueada, senhor.', { locked: true });
      } catch (err) {
        return fail('bloquear_tela', err);
      }
    },

    async controlarVolume(args = {}) {
      try {
        if (args.mutar === true || args.mute === true) {
          await systemModel.setMute(true);
          return ok('controlar_volume', 'Áudio silenciado.', { muted: true });
        }
        if (args.mutar === false || args.mute === false) {
          await systemModel.setMute(false);
          return ok('controlar_volume', 'Áudio reativado.', { muted: false });
        }
        if (Number.isFinite(Number(args.ajuste ?? args.delta))) {
          const r = await systemModel.adjustVolume(Number(args.ajuste ?? args.delta));
          return ok('controlar_volume', `Volume ajustado para ${r.volume}%.`, r);
        }
        if (Number.isFinite(Number(args.nivel ?? args.level ?? args.porcentagem))) {
          const r = await systemModel.setVolume(Number(args.nivel ?? args.level ?? args.porcentagem));
          return ok('controlar_volume', `Volume em ${r.volume}%.`, r);
        }
        const cur = await systemModel.getVolume();
        return ok('controlar_volume', cur !== null ? `Volume atual em ${cur}%.` : 'Não foi possível ler o volume.', { volume: cur });
      } catch (err) {
        return fail('controlar_volume', err);
      }
    },

    async controlarBrilho(args = {}) {
      try {
        if (Number.isFinite(Number(args.ajuste ?? args.delta))) {
          const r = await systemModel.adjustBrightness(Number(args.ajuste ?? args.delta));
          return ok('controlar_brilho', `Brilho ajustado para ${r.brightness}%.`, r);
        }
        if (Number.isFinite(Number(args.nivel ?? args.level ?? args.porcentagem))) {
          const r = await systemModel.setBrightness(Number(args.nivel ?? args.level ?? args.porcentagem));
          return ok('controlar_brilho', `Brilho em ${r.brightness}%.`, r);
        }
        const cur = await systemModel.getBrightness();
        return ok('controlar_brilho', cur !== null ? `Brilho atual em ${cur}%.` : 'Não foi possível ler o brilho.', { brightness: cur });
      } catch (err) {
        return fail('controlar_brilho', err);
      }
    },

    async solicitarExclusaoPessoal(args = {}) {
      try {
        const pasta = String(args.pasta ?? args.folder ?? '').trim();
        const item = String(args.item ?? args.arquivo ?? args.caminho ?? '').trim();
        if (!pasta || !item) throw new Error('Informe a pasta e o arquivo/subpasta a apagar.');
        // Validate path immediately against whitelist
        systemModel.resolveAllowedPersonalPath(pasta, item, workspaceDir, serverDir);
        pendingConfirmation = { type: 'delete_personal', pasta, item, createdAt: Date.now() };
        return ok(
          'apagar_arquivo_pessoal',
          `Confirma apagar "${item}" da pasta "${pasta}"? Diga "sim" ou "confirmo".`,
          { requiresConfirmation: true, pasta, item }
        );
      } catch (err) {
        return fail('apagar_arquivo_pessoal', err);
      }
    },

    async solicitarEsvaziarLixeira() {
      pendingConfirmation = { type: 'empty_trash', createdAt: Date.now() };
      return ok(
        'esvaziar_lixeira',
        'Confirma esvaziar toda a lixeira? Esta ação é permanente. Diga "sim" ou "confirmo".',
        { requiresConfirmation: true }
      );
    },

    async confirmarAcaoPendente(args = {}) {
      if (!pendingConfirmation) {
        return ok('confirmar_acao_pendente', 'Não há nenhuma ação pendente para confirmar.');
      }
      const action = pendingConfirmation;
      pendingConfirmation = null;

      if (Date.now() - action.createdAt > 120000) {
        return ok('confirmar_acao_pendente', 'A confirmação expirou. Repita o pedido se desejar prosseguir.');
      }
      if (args.confirmar === false) {
        return ok('confirmar_acao_pendente', 'Ação cancelada.');
      }

      try {
        if (action.type === 'empty_trash') {
          await systemModel.emptyTrash();
          return ok('esvaziar_lixeira', 'Lixeira esvaziada com sucesso.', { emptied: true });
        }
        if (action.type === 'delete_global') {
          // Exclusão global exige confirmação verbal explícita ("sim"/"confirmo").
          if (args.confirmar !== true) {
            pendingConfirmation = action; // mantém pendente para nova tentativa
            return ok(
              'confirmar_acao_pendente',
              `Tem certeza que deseja excluir "${action.path}"? Responda "sim" para confirmar ou "não" para cancelar.`,
              { requiresConfirmation: true, path: action.path }
            );
          }
          const r = await systemModel.deleteGlobalPath(action.path, { serverDir });
          return ok('excluir_arquivo', `Excluído com sucesso: ${action.path}.`, r);
        }
        if (action.type === 'power') {
          // Ações de energia exigem confirmação explícita ("sim"/"confirmo").
          if (args.confirmar !== true) {
            pendingConfirmation = action;
            return ok(
              'confirmar_acao_pendente',
              `Confirma ${action.label}? Responda "sim" para confirmar ou "não" para cancelar.`,
              { requiresConfirmation: true, powerAction: action.powerAction }
            );
          }
          const r = await systemModel.systemPower(action.powerAction);
          return ok('acao_sistema', `${action.label} executada.`, r);
        }
        if (action.type === 'delete_personal') {
          const r = await systemModel.deletePersonalItem({
            folderAlias: action.pasta,
            relativeItem: action.item,
            workspaceDir,
            serverDir
          });
          return ok('apagar_arquivo_pessoal', `Item "${action.item}" removido de "${action.pasta}".`, r);
        }
      } catch (err) {
        return fail('confirmar_acao_pendente', err);
      }
      return ok('confirmar_acao_pendente', 'Nenhuma ação executada.');
    },

    async controlarJanela(args = {}) {
      try {
        const acao = String(args.acao ?? args.action ?? 'minimizar').trim();
        const alvo = String(args.alvo ?? args.target ?? '').trim();
        const r = await systemModel.controlWindow({ action: acao, target: alvo });
        return ok('controlar_janela', `Janela ${alvo || 'atual'}: ${acao}.`, r);
      } catch (err) {
        return fail('controlar_janela', err);
      }
    },

    async novaGuiaNavegador(args = {}) {
      try {
        const navegador = String(args.navegador ?? args.browser ?? 'brave').trim();
        const url = String(args.url ?? '').trim();
        const r = await systemModel.newBrowserTab({ browser: navegador, url });
        return ok('nova_guia_navegador', `Nova guia aberta no ${/chrome/i.test(navegador) ? 'Chrome' : 'Brave'}.`, r);
      } catch (err) {
        return fail('nova_guia_navegador', err);
      }
    },

    /* ---------------- Acesso Global a Arquivos ---------------- */

    async listarArquivosGlobais(args = {}) {
      try {
        const alvo = String(args.caminho ?? args.path ?? args.diretorio ?? args.pasta ?? '').trim();
        if (!alvo) throw new Error('Informe o caminho da pasta a listar.');
        const r = systemModel.listGlobalDir(alvo, { serverDir });
        const names = r.items.slice(0, 20).map((i) => `${i.type === 'pasta' ? '📁' : '📄'} ${i.name}`).join(', ');
        return ok(
          'listar_arquivos',
          `${r.items.length} item(ns) em ${r.path}: ${names}${r.items.length > 20 ? '…' : ''}`,
          { path: r.path, items: r.items }
        );
      } catch (err) {
        return fail('listar_arquivos', err);
      }
    },

    async criarArquivoGlobal(args = {}) {
      try {
        const caminho = String(args.caminho ?? args.path ?? args.arquivo ?? '').trim();
        if (!caminho) throw new Error('Informe o caminho do arquivo ou pasta a criar.');
        const r = systemModel.createGlobalEntry(
          { caminho, conteudo: args.conteudo ?? args.content ?? '', tipo: args.tipo ?? args.type ?? 'arquivo' },
          { serverDir }
        );
        return ok(
          'criar_arquivo',
          r.created === 'pasta' ? `Pasta criada: ${r.path}.` : `Arquivo criado: ${r.path}.`,
          r
        );
      } catch (err) {
        return fail('criar_arquivo', err);
      }
    },

    async excluirArquivoGlobal(args = {}) {
      try {
        const alvo = String(args.caminho ?? args.path ?? args.arquivo ?? '').trim();
        if (!alvo) throw new Error('Informe o caminho do arquivo ou pasta a excluir.');
        const preview = systemModel.previewGlobalDelete(alvo, { serverDir });
        pendingConfirmation = { type: 'delete_global', path: preview.path, createdAt: Date.now() };
        return ok(
          'excluir_arquivo',
          `Confirma excluir ${preview.type} "${preview.path}"? Esta ação é permanente. Diga "sim" ou "confirmo".`,
          { requiresConfirmation: true, path: preview.path, itemType: preview.type }
        );
      } catch (err) {
        return fail('excluir_arquivo', err);
      }
    },

    async moverOuCopiarArquivo(args = {}) {
      try {
        const origem = String(args.origem ?? args.de ?? args.origem_path ?? args.path ?? '').trim();
        const destino = String(args.destino ?? args.para ?? args.to ?? args.destino_path ?? '').trim();
        const modo = String(args.modo ?? args.mode ?? args.acao ?? 'mover').toLowerCase();
        if (!origem || !destino) throw new Error('Informe a origem e o destino.');
        const isCopy = /copi/.test(modo);
        const r = systemModel.moveOrCopyGlobal({ origem, destino, modo: isCopy ? 'copiar' : 'mover' }, { serverDir });
        return ok(
          isCopy ? 'copiar_arquivo' : 'mover_arquivo',
          isCopy ? `Copiado para ${r.to}.` : `Movido para ${r.to}.`,
          r
        );
      } catch (err) {
        return fail(/copi/.test(String(args.modo ?? args.acao ?? '')) ? 'copiar_arquivo' : 'mover_arquivo', err);
      }
    },

    /* ---------------- Ações de energia (com confirmação) ---------------- */

    async acaoSistema(args = {}) {
      try {
        const br = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
        const raw = br(String(args.acao ?? args.action ?? args.comando ?? ''));
        const labels = {
          desligar: 'desligar o computador',
          desliga: 'desligar o computador',
          shutdown: 'desligar o computador',
          reiniciar: 'reiniciar o computador',
          reinicia: 'reiniciar o computador',
          restart: 'reiniciar o computador',
          suspender: 'suspender o computador',
          suspende: 'suspender o computador',
          sleep: 'suspender o computador',
          hibernar: 'hibernar o computador',
          hibernate: 'hibernar o computador'
        };
        const powerAction = labels[raw];
        if (!powerAction) throw new Error(`Ação de sistema não reconhecida: "${args.acao}".`);
        const key = Object.keys(labels).find((k) => labels[k] === powerAction);
        pendingConfirmation = { type: 'power', powerAction: key, label: powerAction, createdAt: Date.now() };
        return ok(
          'acao_sistema',
          `Confirma ${powerAction}? Responda "sim" ou "confirmo".`,
          { requiresConfirmation: true, powerAction: key }
        );
      } catch (err) {
        return fail('acao_sistema', err);
      }
    },

    /* ---------------- Atalhos de teclado globais ---------------- */

    async pressionarAtalho(args = {}) {
      try {
        const combo = String(args.teclas ?? args.combo ?? args.keys ?? args.atalho ?? '').trim();
        if (!combo) throw new Error('Informe a combinação de teclas (ex.: ctrl+c).');
        const r = await systemModel.pressShortcut(combo);
        return ok(
          'pressionar_atalho',
          `Atalho ${combo} enviado para a janela ativa, senhor.`,
          { combo, via: r.via }
        );
      } catch (err) {
        return fail('pressionar_atalho', err);
      }
    },

    /* ---------------- QR Code ---------------- */

    async gerarQrCode(args = {}) {
      try {
        const modo = String(args.modo ?? args.mode ?? 'texto').toLowerCase();
        const r = await systemModel.generateQrCode(
          { modo, conteudo: args.conteudo ?? args.texto ?? args.content, caminho: args.caminho ?? args.arquivo ?? args.path },
          { workspaceDir, serverDir }
        );
        const labels = { wifi: 'do Wi-Fi', arquivo: 'do arquivo', texto: 'do texto' };
        return ok(
          'gerar_qrcode',
          `QR Code ${labels[modo] || ''} gerado e salvo em ${r.file}, senhor.`,
          { file: r.file, modo: r.modo }
        );
      } catch (err) {
        return fail('gerar_qrcode', err);
      }
    },

    async buscarArquivo(args = {}) {
      try {
        const nome = String(args.nome ?? args.name ?? args.query ?? '').trim();
        const r = systemModel.searchPersonalFiles(
          { nome, extensao: args.extensao ?? args.ext ?? args.formato },
          { workspaceDir }
        );
        if (r.results.length === 0) {
          return ok('buscar_arquivo', `Não encontrei nenhum arquivo com "${nome}" nas pastas permitidas.`, { results: [] });
        }

        let opened = null;
        const shouldOpen = args.abrir === true || (args.abrir !== false && r.results.length === 1);
        if (shouldOpen) {
          const { real } = systemModel.resolveGlobalPath(r.results[0].path, { serverDir });
          opened = await systemModel.openLocalPath(real);
        }

        const list = r.results.slice(0, 5).map((f) => f.name).join(', ');
        return ok(
          'buscar_arquivo',
          `${r.results.length} resultado(s) para "${nome}": ${list}${opened?.opened ? ' Aberto.' : ''}`,
          { results: r.results, opened }
        );
      } catch (err) {
        return fail('buscar_arquivo', err);
      }
    }
  };
}
