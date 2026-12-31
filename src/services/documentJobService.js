import path from 'node:path';
import fs from 'node:fs';
import { parseContentBlocks, normOpts } from '../models/document/contentBlocks.js';
import { orderAndDedupeSections, orderMarkdownSections, CANONICAL_STRUCTURE_NOTE } from '../../JARVIS_Server/config/documentStructure.js';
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

  /** Extrai requisitos do pedido: capa, sumário e limites de páginas. */
  function detectConstraints(text) {
    const t = String(text || '');
    const low = t.toLowerCase();
    const out = {};
    if (/\bcapa\b/.test(low)) out.incluirCapa = true;
    if (/sum[aá]rio/.test(low)) out.incluirSumario = true;
    // "máximo 20 páginas", "no máximo 20 páginas", "até 20 páginas"
    let m = low.match(/(?:m[aá]ximo(?: de)?|at[eé]|no m[aá]ximo(?: de)?)\s*(\d{1,3})\s*p[aá]ginas?/);
    if (m) out.maxPages = parseInt(m[1], 10);
    // "entre 15 e 20 páginas", "de 15 a 20 páginas"
    m = low.match(/(?:entre|de)\s*(\d{1,3})\s*(?:e|a)\s*(\d{1,3})\s*p[aá]ginas?/);
    if (m) { out.minPages = parseInt(m[1], 10); out.maxPages = parseInt(m[2], 10); }
    // "20 páginas" exato (sem min/max explícito)
    if (!out.maxPages) {
      m = low.match(/\b(\d{1,3})\s*p[aá]ginas?\b/);
      if (m) { out.minPages = parseInt(m[1], 10); out.maxPages = parseInt(m[1], 10); }
    }
    return out;
  }

  const resolveFinalPath = ({ filename, folder = '', format = '' }) => {
    let effectiveFilename = filename;
    const fmtRaw = String(format || '').toLowerCase().replace(/^\./, '');
    if (fmtRaw && !path.extname(String(filename || ''))) {
      effectiveFilename = `${filename}.${fmtRaw}`;
    }
    return documentModel.resolveTarget({ filename: effectiveFilename, folder });
  };

  async function generateContent({ filename, title, format, content, opts, constraints = {}, tighten = 1 }) {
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

    // Orçamento de extensão: ~500 palavras/página (Arial 12, A4, justif.).
    // Se o usuário pediu limite de páginas, o LLM recebe o tamanho-alvo.
    const targetPages = constraints.maxPages
      ? Math.max(1, Math.round(((constraints.minPages || 1) + constraints.maxPages) / 2))
      : constraints.minPages || 0;
    const totalWords = targetPages ? Math.round(targetPages * 500 * tighten) : 0;
    const pageNote = constraints.maxPages
      ? `O documento DEVE ter entre ${constraints.minPages || 1} e ${constraints.maxPages} páginas — calibre a profundidade para caber nesse limite.`
      : '';

    const ctx = [
      `Documento: "${title || filename}" (${format === 'pdf' ? 'PDF' : 'DOCX'}).`,
      `Arquivo: ${filename}`,
      opts?.incluirCapa ? 'Incluir página de capa com o título.' : '',
      opts?.incluirSumario ? 'Incluir sumário.' : '',
      pageNote,
      CANONICAL_STRUCTURE_NOTE,
      totalWords ? `Orçamento total: ~${totalWords} palavras para o documento inteiro.` : '',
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
    const perSectionWords = totalWords ? Math.max(300, Math.round(totalWords / sections.length)) : 0;
    for (const heading of sections) {
      const isRefs = /refer[eê]ncia/i.test(heading);
      const wordHint = perSectionWords && !isRefs
        ? `Escreva aproximadamente ${perSectionWords} palavras nesta seção (~${Math.max(4, Math.round(perSectionWords / 110))} parágrafos).`
        : '';
      // Uma seção que falha (503, timeout, rate limit) não derruba o
      // documento inteiro: tenta 1x e, persistindo, omite a seção.
      let sectionText = '';
      for (let sTry = 0; sTry < 2; sTry++) {
        try {
          const res = await aiRouter.generatePlainText(
            `${ctx}\n\nEscreva AGORA apenas o conteúdo desta seção: "${heading.replace(/^#+\s*/, '')}".\n${wordHint}\n` +
            (isRefs ? 'Use as FONTES PESQUISADAS como base das referências no formato ABNT.\n' : ''),
            { systemPrompt: SECTION_PROMPT, maxTokens: 8192, timeoutMs: 90000 }
          );
          sectionText = res.text || '';
          break;
        } catch (err) {
          console.warn(`[Docs] Seção "${heading}" falhou (tentativa ${sTry + 1}): ${err.message}`);
          if (sTry === 1) sectionText = '';
        }
      }
      let body = String(sectionText || '').trim();
      // Remove vazamento: seção não-referência às vezes termina com seu
      // próprio bloco "## Referências" / "REFERÊNCIAS:" — corta tudo dali.
      if (!isRefs && body) {
        const cut = body.search(/\n#{0,4}\s*refer[eê]ncias|\nREFER[EÊ]NCIAS\s*:?/i);
        if (cut > 0) body = body.slice(0, cut).trim();
      }
      if (body) parts.push(`${heading}\n\n${body}`);
    }
    // Ordena pela estrutura canônica (Introdução -> ... -> Referências por
    // último) e remove títulos duplicados que o LLM gerou.
    const full = orderAndDedupeSections(parts).join('\n\n');
    return { text: full || brief, engine: 'llm-sections' };
  }

  async function runJob(job) {
    const { filename, content, folder, format, title, opts, charts, constraints = {} } = job;
    try {
      broadcastState('construindo_arquivo', 'Construindo arquivo...', { startedAt: Date.now() });

      // Ciclo de verificação: até 3 tentativas. Cada tentativa gera o
      // conteúdo, constrói o arquivo e VERIFICA os requisitos (páginas
      // dentro do range pedido, arquivo íntegro). Falhou -> corrige o
      // orçamento (mais enxuto se estourou, mais cheio se ficou curto)
      // e tenta de novo. Na 3ª falha entrega o melhor resultado mesmo
      // assim, com aviso no log.
      const MAX_ATTEMPTS = 3;
      let pages = null;
      let body = '';
      let engine = '';
      let lastPages = null;
      let tighten = 1;

      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        let gen;
        try {
          gen = await generateContent({
            filename, title, format, content, opts, constraints, tighten
          });
        } catch (genErr) {
          // Provedores todos fora: não trava nem fala erro — tenta de novo
          // na próxima tentativa e, se persistir, cai no modo "conteúdo bruto".
          console.warn(`[Docs] Geração falhou (tentativa ${attempt}): ${genErr.message}`);
          if (attempt === MAX_ATTEMPTS) {
            body = String(content ?? '').trim();
            engine = 'raw-fallback';
            break; // entrega o que o usuário pediu, mesmo sem expansão
          }
          tighten *= 0.85;
          continue;
        }
        body = gen.text; engine = gen.engine;
        if (!body) throw new Error('Nenhum conteúdo gerado para o documento.');
        // Ordenação canônica em TODOS os modos (seções, monolítico,
        // raw-fallback): reordena seções por heading e remove duplicatas.
        body = orderMarkdownSections(body);

        const blocks = parseContentBlocks(body.normalize('NFC'));
        for (const spec of Array.isArray(charts) ? charts : []) {
          if (spec && spec.type) blocks.push({ type: 'chart', spec });
        }

        const fmtRaw = String(format || '').toLowerCase().replace(/^\./, '');
        const isRich = fmtRaw === 'pdf' || fmtRaw === 'docx' ||
          /\.(pdf|docx)$/i.test(String(filename || ''));

        if (!isRich) break; // formato simples: writers Node direto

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

        if (!(py?.ok && fs.existsSync(outPath))) {
          if (py && !py.ok) console.warn(`[Docs] document_builder.py falhou: ${py.error}`);
          else console.warn('[Docs] Python indisponível.');
          break; // cai no fallback Node abaixo
        }

        pages = py.pages ?? null;
        lastPages = pages;
        const stats = fs.statSync(outPath);

        // ---- Verificação de requisitos ----
        const failures = [];
        if (constraints.maxPages && pages && pages > constraints.maxPages) {
          failures.push(`páginas ${pages} > máx ${constraints.maxPages}`);
        }
        if (constraints.minPages && pages && pages < constraints.minPages) {
          failures.push(`páginas ${pages} < mín ${constraints.minPages}`);
        }
        if (!stats.size || stats.size < 2000) failures.push('arquivo pequeno/demais');

        if (!failures.length) {
          finishJob(job, {
            success: true,
            path: workspace.toRelative(outPath),
            filename: path.basename(outPath),
            format: ext,
            size: stats.size,
            pages,
            engine
          });
          return;
        }

        console.warn(`[Docs] Tentativa ${attempt}/${MAX_ATTEMPTS} falhou: ${failures.join('; ')}.`);
        // Ajusta o orçamento para a próxima tentativa:
        // estourou páginas -> enxuga; ficou curto -> expande.
        if (pages && constraints.maxPages && pages > constraints.maxPages) tighten *= 0.7;
        else if (pages && constraints.minPages && pages < constraints.minPages) tighten *= 1.3;
        else tighten *= 0.85;
      }

      // Esgotou tentativas ou caiu no fallback: entrega o último arquivo
      // construído (ou gera via writers Node) e avisa.
      if (pages !== null) {
        console.warn(`[Docs] Entregando após ${MAX_ATTEMPTS} tentativas (${lastPages} páginas).`);
      } else {
        // Fallback Node: writers pdfkit/docx (funciona sem Python).
        const result = await documentModel.createDocument({
          filename, content: orderMarkdownSections(body), folder, format, title,
          opts: opts || {}, charts: []
        });
        finishJob(job, { ...result, engine });
        return;
      }
      // Rebuild final já existe em disco — localiza e entrega.
      const fmtRaw = String(format || '').toLowerCase().replace(/^\./, '');
      const { targetPath, safeName } = resolveFinalPath({ filename, folder, format: fmtRaw });
      const ext = fmtRaw === 'pdf' || /\.pdf$/i.test(safeName) ? 'pdf' : 'docx';
      const outPath = ext === 'pdf' ? targetPath.replace(/\.[^.]+$/, '.pdf') : targetPath.replace(/\.[^.]+$/, '.docx');
      const stats = fs.statSync(outPath);
      finishJob(job, {
        success: true,
        path: workspace.toRelative(outPath),
        filename: path.basename(outPath),
        format: ext,
        size: stats.size,
        pages: lastPages,
        engine
      });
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
    // Falha silenciosa: volta ao estado neutro sem falar erro — o usuário
    // não fica travado esperando e o mic já está livre.
    broadcastState('falando', 'Erro ao criar arquivo');
    setTimeout(() => broadcastState('ouvindo', ''), 400);
    console.error(`[Docs] Falha ao criar ${job.filename}:`, err);
  }

  return {
    /** Inicia job em background e retorna ACK imediato para o Live falar. */
    startJob(args = {}) {
      const filename = String(args.filename ?? args.nome_arquivo ?? args.name ?? '').trim();
      if (!filename) {
        return { success: false, action: 'criar_documento', error: 'Nome do arquivo não informado.' };
      }
      // Anti-alucinação: ruído no mic pode fazer o Live "ouvir" um pedido
      // e chamar a tool com lixo. Exige filename com letra e conteúdo ou
      // título com substância — chamadas vazias/aleatórias são descartadas.
      const hasLetter = /[\p{L}]/u.test(filename);
      const hasSubstance = String(args.content ?? args.conteudo ?? args.texto ?? '').trim().length > 15 ||
        String(args.titulo ?? args.title ?? '').trim().length > 8 ||
        String(args.filename ?? '').length > 8;
      if (!hasLetter || !hasSubstance) {
        console.warn(`[Docs] Pedido descartado (provável alucinação): filename="${filename}"`);
        return { success: false, action: 'criar_documento', error: 'Pedido incompleto.' };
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

      // Requisitos detectados no texto do pedido (capa, sumário, páginas)
      // — o Live nem sempre mapeia "faz uma capa" para o parâmetro certo.
      const scanText = [job.content, job.title, filename].filter(Boolean).join(' ');
      const constraints = detectConstraints(scanText);
      job.constraints = constraints;
      if (constraints.incluirCapa) job.opts.incluirCapa = true;
      if (constraints.incluirSumario) job.opts.incluirSumario = true;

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
