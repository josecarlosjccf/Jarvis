import path from 'node:path';
import fs from 'node:fs';
import { parseContentBlocks, normOpts } from '../models/document/contentBlocks.js';
import { runPython } from './pythonBridge.js';
import { pesquisarWeb } from './webSearchService.js';

const JOB_TIMEOUT_MS = 300000; // geração por seções pode levar alguns minutos

const OUTLINE_PROMPT = `Você é o arquiteto de documentos do J.A.R.V.I.S. Com base no pedido do usuário, defina a ESTRUTURA COMPLETA do documento.

Responda APENAS com uma lista de seções, uma por linha, usando "## Título da Seção" (use "# " só se for o título do documento inteiro). Inclua seções como Introdução, fundamentação/desenvolvimento detalhado, metodologia, cronograma (se houver), conclusão e referências quando fizer sentido.
Cada seção deve render no mínimo 4-5 parágrafos de 7-15 linhas — portanto crie seções SUFICIENTEMENTE GRANULARES (ex.: em vez de um "Desenvolvimento" único, quebre em "Desenvolvimento - Conceitos", "Desenvolvimento - Impactos", "Desenvolvimento - Legislação", "Desenvolvimento - Casos", etc.).`;

const SECTION_PROMPT = `Você é o redator do J.A.R.V.I.S. Escreva APENAS o conteúdo da seção indicada de um documento maior.

REGRAS DE EXTENSÃO (OBRIGATÓRIAS):
- 4 a 5 parágrafos de texto corrido, cada um com 7 a 15 linhas.
- NUNCA entregue 1-2 parágrafos nem parágrafos de 1-2 linhas.
- Tabelas markdown (| Coluna A | Coluna B | na primeira linha, |---|---| na segunda, dados nas linhas seguintes) são OBRIGATÓRIAS em qualquer seção sobre cronograma, comparações, custos, rendimentos, resultados, estatísticas ou dados — não economize. Inclua AO MENOS UMA tabela por seção que envolva dados.
- Se a seção for Referências, liste as referências no formato ABNT (AUTOR. Título. Local: Editora, ano.) usando as fontes pesquisadas.
- PROIBIDO incluir seção de Referências, lista de fontes ou "REFERÊNCIAS:" a menos que a seção solicitada seja exatamente Referências.
- PROIBIDO repetir o título do documento ou criar seções que serão escritas em outras partes do documento — escreva APENAS o corpo da seção indicada.
- Responda APENAS com o conteúdo da seção em markdown-lite (# apenas se for título, ## para subseções internas). Sem introduções, sem "(continua...)", sem cercas de código envolvendo tudo.
- Português do Brasil, tom formal/técnico.`;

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

  const broadcastState = (state, label, extra = {}) => {
    try {
      hub?.broadcast({ type: 'jarvis_state', state, label: label || '', ...extra });
    } catch { /* sem clientes */ }
  };

  /** Pesquisa web rápida para embasar o documento com fontes reais. */
  async function gatherSources({ title, content }) {
    const query = String(title || content || '').slice(0, 120).trim();
    if (!query) return '';
    try {
      const res = await pesquisarWeb(query);
      const results = Array.isArray(res?.results) ? res.results.slice(0, 5) : [];
      if (!results.length) return '';
      const lines = results.map((r, i) =>
        `${i + 1}. ${r.title || ''} — ${r.url || ''}\n   ${String(r.snippet || '').slice(0, 220)}`
      );
      return `\n\nFONTES PESQUISADAS NA INTERNET (use como base e cite ao final):\n${lines.join('\n')}`;
    } catch {
      return '';
    }
  }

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
    // Só pula o LLM se o conteúdo for realmente um documento completo
    // (>8000 chars E com tabela/gráfico). O Live escreve resumos de ~1-2k
    // chars com ## — esses PRECISAM passar pelo pipeline de expansão.
    const looksComplete = brief.length > 8000 &&
      (/```grafico/.test(brief) || (brief.match(/\|[^\n]*\|/g) || []).length >= 3);
    if (looksComplete) return { text: brief, engine: 'provided' };

    // Pesquisa fontes na web antes de redigir (estudos/pesquisas saem
    // muito melhores com dados reais citados).
    const sources = await gatherSources({ title, content: brief });

    const ctx = [
      `Documento: "${title || filename}" (${format === 'pdf' ? 'PDF' : 'DOCX'}).`,
      `Arquivo: ${filename}`,
      opts?.incluirCapa ? 'Incluir página de capa com o título.' : '',
      opts?.incluirSumario ? 'Incluir sumário.' : '',
      '',
      'PEDIDO DO USUÁRIO / TEMA:',
      brief || '(sem briefing — desenvolva o tema do título com profundidade)',
      sources
    ].filter(Boolean).join('\n');

    // 1) Outline: o LLM define as seções (granulares o suficiente p/ 4-5
    //    parágrafos cada). Se falhar, cai no modo monolítico abaixo.
    let sections = [];
    try {
      const { text: outline } = await aiRouter.generatePlainText(
        `${ctx}\n\nDefina agora a estrutura completa do documento.`,
        { systemPrompt: OUTLINE_PROMPT, maxTokens: 4096, timeoutMs: 60000 }
      );
      sections = String(outline || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => /^#{1,3}\s+/.test(l))
        .slice(0, 12);
    } catch (err) {
      console.warn(`[Docs] Outline falhou (${err.message}) — geração monolítica.`);
    }

    // Modo monolítico (fallback ou conteúdo já completo): uma chamada só.
    if (!sections.length) {
      const { text } = await aiRouter.generatePlainText(
        `${ctx}\n\nEscreva o documento completo agora, seção por seção, com a profundidade máxima.`,
        { systemPrompt: SECTION_PROMPT, maxTokens: 32768, timeoutMs: 110000 }
      );
      return { text: String(text || '').trim() || brief, engine: 'llm-mono' };
    }

    // 2) Geração por seção: cada uma com budget próprio de tokens ->
    //    nenhuma seção sai rasa. Sequencial p/ não estourar rate limit.
    const parts = [];
    for (const heading of sections) {
      const isRefs = /refer[eê]ncia/i.test(heading);
      const { text: sectionText } = await aiRouter.generatePlainText(
        `${ctx}\n\nEscreva AGORA apenas o conteúdo desta seção: "${heading.replace(/^#+\s*/, '')}".\n` +
        (isRefs ? 'Use as FONTES PESQUISADAS como base das referências no formato ABNT.\n' : ''),
        { systemPrompt: SECTION_PROMPT, maxTokens: 8192, timeoutMs: 90000 }
      );
      let body = String(sectionText || '').trim();
      // Remove vazamento: seção não-referência às vezes termina com seu
      // próprio bloco "## Referências" / "REFERÊNCIAS:" — corta tudo dali.
      if (!isRefs && body) {
        const cut = body.search(/\n#{0,4}\s*refer[eê]ncias|\nREFER[EÊ]NCIAS\s*:?/i);
        if (cut > 0) body = body.slice(0, cut).trim();
      }
      if (body) parts.push(`${heading}\n\n${body}`);
    }
    const full = parts.join('\n\n');
    return { text: full || brief, engine: 'llm-sections' };
  }

  async function runJob(job) {
    const { filename, content, folder, format, title, opts, charts } = job;
    try {
      broadcastState('construindo_arquivo', 'Construindo arquivo...', { startedAt: Date.now() });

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
        message: 'Entendido — vou pesquisar as fontes, montar o documento com calma e te aviso por voz. Isso pode levar até uns 30 segundos.'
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
