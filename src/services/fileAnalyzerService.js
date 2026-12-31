import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mammoth from 'mammoth';
import { JARVIS_SYSTEM_PROMPT } from '../config/jarvisPrompt.js';
import { getBrasiliaNow } from './timeSyncService.js';
import { runPython } from './pythonBridge.js';

export const MAX_UPLOAD_FILES = 5;
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const IMAGE_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.heic', '.heif', '.tiff', '.avif'
]);

export function classifyUploadedFile(file) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();

  if (mime.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) {
    const resolvedMime = mime.startsWith('image/') ? mime : `image/${ext.replace('.', '') || 'png'}`;
    return { kind: 'image', mimeType: resolvedMime, ext };
  }
  if (mime === 'application/pdf' || ext === '.pdf') {
    return { kind: 'pdf', mimeType: 'application/pdf', ext: '.pdf' };
  }
  if (mime === 'text/csv' || mime === 'application/vnd.ms-excel' || ext === '.csv') {
    return { kind: 'csv', mimeType: 'text/csv', ext: '.csv' };
  }
  if (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === '.docx'
  ) {
    return {
      kind: 'docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ext: '.docx'
    };
  }

  return null;
}

export function validateUploadBatch(files) {
  if (!files || files.length === 0) {
    throw new Error('Nenhum arquivo enviado.');
  }
  if (files.length > MAX_UPLOAD_FILES) {
    throw new Error(`Limite excedido: máximo de ${MAX_UPLOAD_FILES} arquivos por vez.`);
  }

  let totalBytes = 0;
  for (const f of files) {
    totalBytes += f.size || 0;
    if (!classifyUploadedFile(f)) {
      throw new Error(
        `Formato não suportado (${f.originalname}). Aceitos: imagens, PDF, CSV e DOCX.`
      );
    }
  }

  if (totalBytes > MAX_UPLOAD_BYTES) {
    const mb = (totalBytes / (1024 * 1024)).toFixed(2);
    throw new Error(`Tamanho total (${mb} MB) excede o limite máximo de 20 MB.`);
  }

  return totalBytes;
}

const truncateText = (t) => (t.length > 60000 ? t.slice(0, 60000) + '\n...[truncado]' : t);

/**
 * Parsing de documentos 100% em Python (document_parser.py): pdf, docx, csv,
 * json, html, txt — grava o upload em temp e devolve texto estruturado.
 * Retorna { text, scanned } ou null se Python indisponível/falhar.
 */
async function extractDocumentWithPython(file, kind) {
  const safeName = path.basename(file.originalname || 'upload').replace(/[^\w.\-]+/g, '_');
  const tmpPath = path.join(os.tmpdir(), `jarvis_extract_${Date.now()}_${safeName}`);
  try {
    await fs.promises.writeFile(tmpPath, file.buffer);
    const res = await runPython('document_parser.py', { path: tmpPath, kind }, { timeoutMs: 45000 });
    if (!res?.ok) return null;
    return { text: res.text || '', scanned: Boolean(res.scanned) };
  } catch {
    return null;
  } finally {
    fs.promises.unlink(tmpPath).catch(() => {});
  }
}

export async function processUploadedFiles(files) {
  validateUploadBatch(files);
  const processed = [];

  for (const file of files) {
    const info = classifyUploadedFile(file);
    if (info.kind === 'image') {
      processed.push({
        name: file.originalname,
        kind: info.kind,
        mimeType: info.mimeType,
        size: file.size,
        base64: file.buffer.toString('base64'),
        extractedText: null
      });
    } else if (info.kind === 'pdf') {
      // Python extrai o texto localmente: economiza tokens de visão e funciona
      // mesmo sem multimodal. PDF escaneado (sem camada de texto) mantém base64.
      const py = await extractDocumentWithPython(file, 'pdf');
      if (py && py.text && !py.scanned) {
        processed.push({
          name: file.originalname,
          kind: 'pdf',
          mimeType: info.mimeType,
          size: file.size,
          base64: null,
          extractedText: truncateText(py.text)
        });
      } else {
        processed.push({
          name: file.originalname,
          kind: 'pdf',
          mimeType: info.mimeType,
          size: file.size,
          base64: file.buffer.toString('base64'),
          extractedText: null
        });
      }
    } else if (info.kind === 'csv') {
      // Parsing estruturado em Python (cabeçalhos + amostra de linhas);
      // fallback: texto bruto do buffer.
      const pyCsv = await extractDocumentWithPython(file, 'csv');
      const raw = file.buffer.toString('utf8');
      processed.push({
        name: file.originalname,
        kind: 'csv',
        mimeType: 'text/csv',
        size: file.size,
        base64: null,
        extractedText: truncateText(pyCsv?.text || raw)
      });
    } else if (info.kind === 'docx') {
      // Python (python-docx) primeiro — extrai também tabelas; mammoth é fallback.
      const py = await extractDocumentWithPython(file, 'docx');
      let text = py?.text || '';
      if (!text) {
        const result = await mammoth.extractRawText({ buffer: file.buffer });
        text = (result.value || '').trim();
      }
      processed.push({
        name: file.originalname,
        kind: 'docx',
        mimeType: info.mimeType,
        size: file.size,
        base64: null,
        extractedText: text.length > 60000 ? text.slice(0, 60000) + '\n...[truncado]' : text
      });
    }
  }

  return processed;
}

export async function analyzeFilesMultimodal({ geminiApiKey, prompt, processedFiles, aiRouter }) {
  const parts = [];

  for (const f of processedFiles) {
    if (f.base64) {
      parts.push({ text: `[Arquivo anexado (${f.kind.toUpperCase()}): ${f.name}]` });
      parts.push({ inlineData: { mimeType: f.mimeType, data: f.base64 } });
    } else if (f.extractedText !== null) {
      parts.push({
        text: `[Conteúdo extraído de ${f.name} (${f.kind.toUpperCase()})]:\n${f.extractedText}`
      });
    }
  }

  parts.push({
    text:
      prompt ||
      'Analise os arquivos anexados acima e apresente um resumo claro, objetivo e útil em Português do Brasil para o José.'
  });

  if (geminiApiKey && !aiRouter?.isGeminiInCooldown()) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiApiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: `${JARVIS_SYSTEM_PROMPT}\n\n${getBrasiliaNow().promptLine}` }]
            },
            contents: [{ role: 'user', parts }],
            generationConfig: { temperature: 0.4, maxOutputTokens: 900 }
          }),
          signal: AbortSignal.timeout(30000)
        }
      );

      if (res.status === 429) {
        aiRouter?.markGeminiCooldown(60000, 'HTTP 429 em análise multimodal');
      } else if (res.ok) {
        const data = await res.json();
        const reply = (data.candidates?.[0]?.content?.parts || [])
          .map((p) => p.text || '')
          .join('')
          .trim();
        if (reply) {
          console.log('[Núcleo] Análise de arquivos gerada via núcleo multimodal primário.');
          return reply;
        }
      }
    } catch (err) {
      console.warn(`[Núcleo] Falha na análise multimodal primária: ${err.message}`);
    }
  }

  if (aiRouter) {
    const textSummary = processedFiles
      .map((f) =>
        f.extractedText !== null
          ? `Arquivo: ${f.name}\n${f.extractedText}`
          : `Arquivo visual/PDF anexado: ${f.name} (${f.mimeType})`
      )
      .join('\n\n---\n\n');

    const { text } = await aiRouter.generateFallbackReply({
      history: [
        {
          role: 'user',
          content: `${prompt || 'Analise os arquivos enviados abaixo:'}\n\n${textSummary}`
        }
      ]
    });
    return text;
  }

  throw new Error('Não foi possível analisar os arquivos no momento.');
}
