/**
 * Controller de documentos: orquestra o DocumentModel (PDF/DOCX/texto)
 * dentro de JARVIS_Workspace/.
 */
export function createDocumentController({ documentModel }) {
  return {
    async criarDocumento(args = {}) {
      try {
        const filename = String(args.filename ?? args.nome_arquivo ?? args.name ?? '').trim();
        const content = String(args.content ?? args.conteudo ?? args.texto ?? '');
        const folder = String(args.folder ?? args.pasta ?? '').trim();
        const format = String(args.formato ?? args.format ?? '').trim();
        const title = String(args.titulo ?? args.title ?? '').trim();
        // Parâmetros opcionais de formatação (fonte, tamanho, alinhamento,
        // capa, sumário, etc.) + gráficos declarados como argumento.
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
