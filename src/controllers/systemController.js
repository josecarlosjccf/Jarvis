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
export function createSystemController({ systemModel }) {
  return {
    async abrirAplicativoOuSite(args = {}) {
      try {
        const alvo = String(args.alvo || args.alvo || args.nome || args.site || '').trim();
        const result = await systemModel.openAppOrSite(alvo);
        const descricao = describeOpenTarget(alvo);
        const kindLabel = result.kind === 'site' || result.kind === 'url' ? 'no Brave' : '';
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
        const bat = await systemModel.getBattery();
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
    }
  };
}
