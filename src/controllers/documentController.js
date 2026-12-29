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

        return await documentModel.createDocument({ filename, content, folder, format, title });
      } catch (err) {
        return { success: false, action: 'criar_documento', error: err.message || String(err) };
      }
    }
  };
}
