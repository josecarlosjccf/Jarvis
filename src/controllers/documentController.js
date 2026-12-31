/**
 * Controller de documentos: delega ao DocumentJobService (fluxo assíncrono
 * com estado visual + aviso por voz) ou ao DocumentModel direto quando
 * nenhum job service é injetado (testes/API legada).
 */
export function createDocumentController({ documentModel, documentJobService = null }) {
  return {
    async criarDocumento(args = {}) {
      try {
        if (documentJobService) {
          // ACK imediato: o Live fala a confirmação enquanto o backend
          // redige o conteúdo e o Python monta o arquivo em background.
          return documentJobService.startJob(args);
        }
        const filename = String(args.filename ?? args.nome_arquivo ?? args.name ?? '').trim();
        const content = String(args.content ?? args.conteudo ?? args.texto ?? '');
        const folder = String(args.folder ?? args.pasta ?? '').trim();
        const format = String(args.formato ?? args.format ?? '').trim();
        const title = String(args.titulo ?? args.title ?? '').trim();
        const opts = {};
        for (const k of ['fonte', 'tamanho', 'alinhamento', 'tituloAlinhamento', 'titulo_alinhamento',
          'negrito', 'italico', 'espacamento', 'corTitulo', 'cor_titulo',
          'incluirCapa', 'incluirSumario', 'capa', 'sumario']) {
          if (args[k] !== undefined && args[k] !== null) opts[k] = args[k];
        }
        const charts = Array.isArray(args.graficos) ? args.graficos
          : Array.isArray(args.charts) ? args.charts : [];

        return await documentModel.createDocument({ filename, content, folder, format, title, opts, charts });
      } catch (err) {
        return { success: false, action: 'criar_documento', error: err.message || String(err) };
      }
    }
  };
}
