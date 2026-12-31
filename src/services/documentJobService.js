import path from 'node:path';
import fs from 'node:fs';
import { parseContentBlocks, normOpts } from '../models/document/contentBlocks.js';
import { runPython } from './pythonBridge.js';

const JOB_TIMEOUT_MS = 120000;

const DOC_WRITER_PROMPT = `Você é o redator do J.A.R.V.I.S. Escreva o conteúdo COMPLETO do documento solicitado em markdown-lite, pronto para renderização.

REGRAS DE SINTAXE (markdown-lite):
- # Título principal, ## Seção, ### Sub-seção
- Parágrafos corridos e desenvolvidos (texto corrido, NÃO tópicos) — salvo se o pedido for "em tópicos"/"curto"/"bem resumido"
- Listas: "- item" ou "1. item"
- Tabelas: | Coluna A | Coluna B | seguido de |---|---|
- Citação: "> texto"
- Caixa de destaque: :::destaque ... :::
- Gráfico: bloco \`\`\`grafico seguido de JSON {"type":"bar|line|pie|scatter","title":"...","labels":[...],"values":[...]} e fechamento com \`\`\`

REGRAS DE CONTEÚDO:
- Profundidade máxima: desenvolvimento completo, dados concretos, cálculos, premissas explícitas, projeções por ano quando aplicável, tabelas comparativas e referências bibliográficas ao final quando for trabalho acadêmico/pesquisa.
- Responda APENAS com o corpo do documento em markdown-lite — sem introduções como "Aqui está", sem comentários, sem cercas de código envolvendo tudo.
- Português do Brasil, tom formal/técnico conforme o tema.`;

/**
 * Orquestra a criação assíncrona de documentos DOCX/PDF:
 * 1) backend gera/redige o conteúdo via LLM de texto (alto max_tokens);
 * 2) envia blocos estruturados ao document_builder.py (python-docx/fpdf2
 *    + matplotlib 300 DPI);
 * 3) avisa o front (jarvis_state) e fala o resultado via hub.speakPriority.
 * Fallback: se Python indisponível, usa os writers Node (pdfkit/docx).
 */
export function createDocumentJobService({ workspace, documentModel, hub, aiRouter }) {
  const activeJobs = new Set();

  const broadcastState = (state, label) => {
    try {
      hub?.broadcast({ type: 'jarvis_state', state, label: label || '' });
    } catch { /* sem clientes */ }
  };

  const resolveFinalPath = ({ filename, folder = '', format = '' }) => {
    let effectiveFilename = filename;
    const fmtRaw = String(format || '').toLowerCase().replace(/^\./, '');
    if (fmtRaw && !path.extname(String(filename || ''))) {
      effectiveFilename = `${filename}.${fmtRaw}`;
    }
    return documentModel.resolveTarget({ filename: effectiveFilename, folder });
  };

  async function generateContent({ filename, title, format, content, opts }) {
    const brief = String(content ?? '').trim();
    // Conteúdo já substancial e estruturado -> usa direto (economiza LLM).
    const looksComplete = brief.length > 900 && /#{1,3}\s|\|.*\||```grafico/.test(brief);
    if (looksComplete) return { text: brief, engine: 'provided' };

    const prompt = [
      `Crie o documento "${title || filename}" (${format === 'pdf' ? 'PDF' : 'DOCX'}).`,
      `Arquivo: ${filename}`,
      opts?.incluirCapa ? 'Incluir página de capa com o título.' : '',
      opts?.incluirSumario ? 'Incluir sumário.' : '',
      '',
      'CONTEÚDO SOLICITADO / IDEIA DO USUÁRIO:',
      brief || '(sem briefing — desenvolva o tema do título com profundidade)',
      '',
      'Escreva o documento completo agora.'
    ].filter(Boolean).join('\n');

    const { text } = await aiRouter.generatePlainText(prompt, {
      systemPrompt: DOC_WRITER_PROMPT,
      maxTokens: 16384,
      timeoutMs: 90000
    });
    return { text: String(text || '').trim() || brief, engine: 'llm' };
  }

  async function runJob(job) {
    const { filename, content, folder, format, title, opts, charts } = job;
    try {
      broadcastState('criando_arquivo', 'Criando arquivo...');

      const { text: body, engine } = await generateContent({ filename, title, format, content, opts });
      if (!body) throw new Error('Nenhum conteúdo gerado para o documento.');

      const blocks = parseContentBlocks(body.normalize('NFC'));
      // Gráficos passados como argumento viram blocos chart ao final.
      for (const spec of Array.isArray(charts) ? charts : []) {
        if (spec && spec.type) blocks.push({ type: 'chart', spec });
      }

      const fmtRaw = String(format || '').toLowerCase().replace(/^\./, '');
      const isRich = fmtRaw === 'pdf' || fmtRaw === 'docx' ||
        /\.(pdf|docx)$/i.test(String(filename || ''));

      if (isRich) {
        const { targetPath, safeName } = resolveFinalPath({ filename, folder, format: fmtRaw });
        const ext = fmtRaw === 'pdf' || /\.pdf$/i.test(safeName) ? 'pdf' : 'docx';
        const outPath = ext === 'pdf' ? targetPath.replace(/\.[^.]+$/, '.pdf') : targetPath.replace(/\.[^.]+$/, '.docx');
        fs.mkdirSync(path.dirname(outPath), { recursive: true });

        const py = await runPython(
          'document_builder.py',
          {
            out_path: outPath,
            format: ext,
            title: String(title || '').trim() || safeName,
            blocks,
            opts: normOpts(opts || {})
          },
          { timeoutMs: JOB_TIMEOUT_MS, maxStdout: 1024 * 1024 }
        );

        if (py?.ok && fs.existsSync(outPath)) {
          const stats = fs.statSync(outPath);
          finishJob(job, {
            success: true,
            path: workspace.toRelative(outPath),
            filename: path.basename(outPath),
            format: ext,
            size: stats.size,
            engine
          });
          return;
        }
        if (py && !py.ok) {
          console.warn(`[Docs] document_builder.py falhou: ${py.error} — tentando writers Node.`);
        } else {
          console.warn('[Docs] Python indisponível — usando writers Node (pdfkit/docx).');
        }
      }

      // Fallback Node: writers pdfkit/docx (funciona sem Python).
      const result = await documentModel.createDocument({
        filename, content: body, folder, format, title,
        opts: opts || {}, charts: []
      });
      finishJob(job, { ...result, engine });
    } catch (err) {
      failJob(job, err);
    }
  }

  function finishJob(job, result) {
    activeJobs.delete(job);
    const name = result.filename || job.filename;
    broadcastState('falando', 'Arquivo pronto');
    hub?.speakPriority(
      `Senhor, o arquivo ${name} ficou pronto e está salvo no workspace.`
    );
    console.log(`[Docs] ${name} criado (${result.engine || 'node'}) — ${result.size || '?'} bytes`);
  }

  function failJob(job, err) {
    activeJobs.delete(job);
    broadcastState('falando', 'Erro ao criar arquivo');
    const msg = String(err?.message || err || 'erro desconhecido').slice(0, 120);
    hub?.speakPriority(`Senhor, houve um erro ao criar o arquivo: ${msg}.`);
    console.error(`[Docs] Falha ao criar ${job.filename}:`, err);
  }

  return {
    /** Inicia job em background e retorna ACK imediato para o Live falar. */
    startJob(args = {}) {
      const filename = String(args.filename ?? args.nome_arquivo ?? args.name ?? '').trim();
      if (!filename) {
        return { success: false, action: 'criar_documento', error: 'Nome do arquivo não informado.' };
      }
      const job = {
        filename,
        content: String(args.content ?? args.conteudo ?? args.texto ?? ''),
        folder: String(args.folder ?? args.pasta ?? '').trim(),
        format: String(args.formato ?? args.format ?? '').trim(),
        title: String(args.titulo ?? args.title ?? '').trim(),
        opts: args.opts || {},
        charts: Array.isArray(args.graficos) ? args.graficos
          : Array.isArray(args.charts) ? args.charts : []
      };
      //_opts vindos do controller já vêm achatados; normaliza aqui também.
      const flat = {};
      for (const k of ['fonte', 'tamanho', 'alinhamento', 'tituloAlinhamento', 'titulo_alinhamento',
        'negrito', 'italico', 'espacamento', 'corTitulo', 'cor_titulo',
        'incluirCapa', 'incluirSumario', 'capa', 'sumario']) {
        if (args[k] !== undefined && args[k] !== null) flat[k] = args[k];
      }
      job.opts = { ...job.opts, ...flat };

      activeJobs.add(job);
      // Fire-and-forget: o ACK volta na hora; o trabalho corre em background.
      setImmediate(() => { runJob(job).catch((e) => failJob(job, e)); });
      return {
        success: true,
        action: 'criar_documento',
        pending: true,
        filename,
        message: 'Entendido — estou elaborando o arquivo com calma agora. Te aviso por voz assim que ficar pronto.'
      };
    },

    /** Job síncrono legado (testes/API) — espera a conclusão. */
    async runJobNow(args = {}) {
      const ack = this.startJob(args);
      if (!ack.success) return ack;
      const job = [...activeJobs][activeJobs.size - 1];
      await new Promise((resolve) => {
        const t = setInterval(() => {
          if (!activeJobs.has(job)) { clearInterval(t); resolve(); }
        }, 250);
        setTimeout(() => { clearInterval(t); resolve(); }, JOB_TIMEOUT_MS + 30000);
      });
      return { success: true, action: 'criar_documento', completed: true };
    }
  };
}
