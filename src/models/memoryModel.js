import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { getBrasiliaNow } from '../services/timeSyncService.js';

const brotliCompressAsync = promisify(zlib.brotliCompress);

const MAGIC_HEADER = Buffer.from('JVSM');
const LOG_MAGIC_HEADER = Buffer.from('JVSL');
const V3_FORMAT_VERSION = 0x03;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const MAX_RECENT_TURNS = 16;
const KEEP_RECENT_TURNS = 10;
const MAX_SUMMARY_CHARS = 3500;
const MAX_LOG_ENTRIES = 5000;
const DEFAULT_MEMORY_SOFT_LIMIT_BYTES = 256 * 1024;
const DEFAULT_LOGS_SOFT_LIMIT_BYTES = 128 * 1024;

/**
 * Model managing J.A.R.V.I.S. encrypted, Brotli-compressed memory & internal logs in JARVIS_Server/.
 */
export class MemoryModel {
  constructor({
    serverDir,
    workspaceDir,
    secretKeyHex,
    memorySoftLimitBytes = DEFAULT_MEMORY_SOFT_LIMIT_BYTES,
    logsSoftLimitBytes = DEFAULT_LOGS_SOFT_LIMIT_BYTES
  }) {
    this.serverDir = path.resolve(serverDir);
    this.memoryDir = path.join(this.serverDir, 'memory');
    this.logsDir = path.join(this.serverDir, 'logs');
    this.memoryFile = path.join(this.memoryDir, 'jarvis_memory.enc');
    this.logsFile = path.join(this.logsDir, 'jarvis_logs.enc');
    this.legacyLogFile = path.join(this.logsDir, 'jarvis_server.log');
    this.keyFile = path.join(this.serverDir, '.memory.key');
    this.workspaceDir = path.resolve(workspaceDir);
    this.memorySoftLimitBytes = memorySoftLimitBytes;
    this.logsSoftLimitBytes = logsSoftLimitBytes;

    this.ensureServerDirs();
    this.key = this.loadOrCreateKey(secretKeyHex);
    this.migrateLegacyWorkspaceMemory();
    this.state = this.loadMemory();
    this.logEntries = this.loadLogs();
    this.migrateLegacyPlaintextLogs();
    this.cachedPromptBlock = null;
    this.saveTimer = null;
    this.isSaving = false;
    this.pendingSave = false;
    this.logSaveTimer = null;
    this.isSavingLogs = false;
    this.pendingLogSave = false;

    const flushOnExit = () => this.flushSync();
    process.once('SIGINT', flushOnExit);
    process.once('SIGTERM', flushOnExit);
    process.once('beforeExit', flushOnExit);
  }

  ensureServerDirs() {
    fs.mkdirSync(this.memoryDir, { recursive: true });
    fs.mkdirSync(this.logsDir, { recursive: true });
  }

  loadOrCreateKey(secretKeyHex) {
    if (secretKeyHex && /^[0-9a-fA-F]{64}$/.test(secretKeyHex.trim())) {
      return Buffer.from(secretKeyHex.trim(), 'hex');
    }
    if (fs.existsSync(this.keyFile)) {
      const hex = fs.readFileSync(this.keyFile, 'utf8').trim();
      if (/^[0-9a-fA-F]{64}$/.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(this.keyFile, generated.toString('hex'), { encoding: 'utf8', mode: 0o600 });
    return generated;
  }

  migrateLegacyWorkspaceMemory() {
    if (!fs.existsSync(this.workspaceDir)) return;

    const legacyCandidates = [
      path.join(this.workspaceDir, '.jarvis_memory'),
      path.join(this.workspaceDir, '.memory'),
      path.join(this.workspaceDir, 'memory'),
      path.join(this.workspaceDir, 'jarvis_memory.enc')
    ];

    for (const candidate of legacyCandidates) {
      if (!fs.existsSync(candidate)) continue;
      try {
        const stat = fs.statSync(candidate);
        if (stat.isDirectory()) {
          const encInside = path.join(candidate, 'jarvis_memory.enc');
          if (fs.existsSync(encInside) && !fs.existsSync(this.memoryFile)) {
            fs.copyFileSync(encInside, this.memoryFile);
          }
          fs.rmSync(candidate, { recursive: true, force: true });
        } else {
          if (path.basename(candidate) === 'jarvis_memory.enc' && !fs.existsSync(this.memoryFile)) {
            fs.copyFileSync(candidate, this.memoryFile);
          }
          fs.rmSync(candidate, { force: true });
        }
      } catch (err) {
        console.warn(`[Memória] Aviso ao limpar legado (${candidate}): ${err.message}`);
      }
    }
  }

  defaultState() {
    return {
      version: 2,
      updatedAt: getBrasiliaNow().isoSaoPaulo,
      layers: {
        facts: ['Usuário: José (criador e proprietário do sistema).'],
        compactedSummary: '',
        recentTurns: [],
        archiveTurns: []
      }
    };
  }

  #packMemoryForDisk(state) {
    const packTurns = (arr) =>
      (arr || []).map((t) => [
        t.role === 'user' ? 0 : 1,
        t.content,
        t.timestamp ? Math.floor(new Date(t.timestamp).getTime() / 1000) : 0
      ]);
    return {
      v: 3,
      u: Math.floor(getBrasiliaNow().epochMs / 1000),
      f: state.layers.facts || [],
      s: state.layers.compactedSummary || '',
      r: packTurns(state.layers.recentTurns),
      a: packTurns(state.layers.archiveTurns)
    };
  }

  #unpackMemoryFromDisk(parsed) {
    if (parsed?.v === 3) {
      const unpackTurns = (arr) =>
        (arr || []).map(([roleCode, content, epochSec]) => ({
          role: roleCode === 0 ? 'user' : 'assistant',
          content,
          timestamp: epochSec ? new Date(epochSec * 1000).toISOString() : new Date().toISOString()
        }));
      return {
        version: 3,
        updatedAt: parsed.u ? new Date(parsed.u * 1000).toISOString() : new Date().toISOString(),
        layers: {
          facts: Array.isArray(parsed.f) ? parsed.f : [],
          compactedSummary: typeof parsed.s === 'string' ? parsed.s : '',
          recentTurns: unpackTurns(parsed.r),
          archiveTurns: unpackTurns(parsed.a)
        }
      };
    }
    return parsed;
  }

  #deriveSubkey(salt, magicHeader) {
    return Buffer.from(
      crypto.hkdfSync('sha256', this.key, salt, Buffer.concat([magicHeader, Buffer.from('-v3')]), 32)
    );
  }

  encryptAndCompress(obj, magicHeader = MAGIC_HEADER) {
    const payloadObj = magicHeader.equals(MAGIC_HEADER) ? this.#packMemoryForDisk(obj) : obj;
    const jsonBytes = Buffer.from(JSON.stringify(payloadObj), 'utf8');
    const compressed = zlib.brotliCompressSync(jsonBytes, {
      params: {
        [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
        [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY,
        [zlib.constants.BROTLI_PARAM_LGWIN]: 24
      }
    });

    const versionByte = Buffer.from([V3_FORMAT_VERSION]);
    const salt = crypto.randomBytes(SALT_LENGTH);
    const iv = crypto.randomBytes(IV_LENGTH);
    const subkey = this.#deriveSubkey(salt, magicHeader);
    const cipher = crypto.createCipheriv('aes-256-gcm', subkey, iv);
    const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
    return Buffer.concat([magicHeader, versionByte, salt, iv, cipher.getAuthTag(), ciphertext]);
  }

  decryptAndDecompress(buffer, expectedMagic = MAGIC_HEADER) {
    if (buffer.length < expectedMagic.length + IV_LENGTH + AUTH_TAG_LENGTH) {
      throw new Error('Arquivo criptografado corrompido ou incompleto.');
    }
    const magic = buffer.subarray(0, 4);
    if (!magic.equals(expectedMagic)) {
      throw new Error('Cabeçalho inválido no arquivo criptografado.');
    }

    let keyToUse = this.key;
    let ivStart = 4;

    if (buffer[4] === V3_FORMAT_VERSION && buffer.length >= 4 + 1 + SALT_LENGTH + IV_LENGTH + AUTH_TAG_LENGTH) {
      const salt = buffer.subarray(5, 5 + SALT_LENGTH);
      keyToUse = this.#deriveSubkey(salt, expectedMagic);
      ivStart = 5 + SALT_LENGTH;
    }

    const tagStart = ivStart + IV_LENGTH;
    const dataStart = tagStart + AUTH_TAG_LENGTH;
    const iv = buffer.subarray(ivStart, tagStart);
    const authTag = buffer.subarray(tagStart, dataStart);
    const ciphertext = buffer.subarray(dataStart);

    const decipher = crypto.createDecipheriv('aes-256-gcm', keyToUse, iv);
    decipher.setAuthTag(authTag);
    const compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const jsonBytes = zlib.brotliDecompressSync(compressed);
    const parsed = JSON.parse(jsonBytes.toString('utf8'));
    return expectedMagic.equals(MAGIC_HEADER) ? this.#unpackMemoryFromDisk(parsed) : parsed;
  }

  loadMemory() {
    if (!fs.existsSync(this.memoryFile)) {
      const initial = this.defaultState();
      this.saveMemory(initial);
      return initial;
    }

    try {
      const raw = fs.readFileSync(this.memoryFile);
      const parsed = this.decryptAndDecompress(raw);
      return parsed?.layers ? parsed : this.defaultState();
    } catch (err) {
      console.error(`[Memória] Falha ao descriptografar memória existente: ${err.message}`);
      return this.defaultState();
    }
  }

  compactArchiveForBudget(state = this.state) {
    const archive = state.layers.archiveTurns;
    if (!Array.isArray(archive) || archive.length <= 20) return false;

    const keepCount = Math.max(20, Math.floor(archive.length * 0.4));
    const toCompact = archive.slice(0, archive.length - keepCount);
    state.layers.archiveTurns = archive.slice(-keepCount);

    const chunk = toCompact
      .map((t) => `${t.role === 'user' ? 'J' : 'A'}:${t.content.slice(0, 120)}`)
      .join(' | ');
    const combined = state.layers.compactedSummary
      ? `${state.layers.compactedSummary} | ${chunk}`
      : chunk;
    state.layers.compactedSummary =
      combined.length > MAX_SUMMARY_CHARS
        ? '...' + combined.slice(combined.length - MAX_SUMMARY_CHARS)
        : combined;

    return true;
  }

  saveMemory(state = this.state) {
    state.updatedAt = new Date().toISOString();
    let payload = this.encryptAndCompress(state);
    let guard = 0;
    while (payload.length > this.memorySoftLimitBytes && guard < 4) {
      if (!this.compactArchiveForBudget(state)) break;
      payload = this.encryptAndCompress(state);
      guard++;
    }
    const tmpFile = `${this.memoryFile}.tmp`;
    fs.writeFileSync(tmpFile, payload);
    fs.renameSync(tmpFile, this.memoryFile);
  }

  scheduleSave(delayMs = 1200) {
    this.cachedPromptBlock = null;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flushAsync();
    }, delayMs);
  }

  async encryptAndCompressAsync(obj, magicHeader = MAGIC_HEADER) {
    const payloadObj = magicHeader.equals(MAGIC_HEADER) ? this.#packMemoryForDisk(obj) : obj;
    const jsonBytes = Buffer.from(JSON.stringify(payloadObj), 'utf8');
    const compressed = await brotliCompressAsync(jsonBytes, {
      params: {
        [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
        [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY,
        [zlib.constants.BROTLI_PARAM_LGWIN]: 24
      }
    });
    const versionByte = Buffer.from([V3_FORMAT_VERSION]);
    const salt = crypto.randomBytes(SALT_LENGTH);
    const iv = crypto.randomBytes(IV_LENGTH);
    const subkey = this.#deriveSubkey(salt, magicHeader);
    const cipher = crypto.createCipheriv('aes-256-gcm', subkey, iv);
    const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
    return Buffer.concat([magicHeader, versionByte, salt, iv, cipher.getAuthTag(), ciphertext]);
  }

  async flushAsync() {
    if (this.isSaving) {
      this.pendingSave = true;
      return;
    }
    this.isSaving = true;
    try {
      this.state.updatedAt = new Date().toISOString();
      let payload = await this.encryptAndCompressAsync(this.state, MAGIC_HEADER);
      let guard = 0;
      while (payload.length > this.memorySoftLimitBytes && guard < 4) {
        if (!this.compactArchiveForBudget(this.state)) break;
        payload = await this.encryptAndCompressAsync(this.state, MAGIC_HEADER);
        guard++;
      }
      const tmpFile = `${this.memoryFile}.tmp`;
      await fs.promises.writeFile(tmpFile, payload);
      await fs.promises.rename(tmpFile, this.memoryFile);
    } catch (err) {
      console.error(`[Memória] Erro ao salvar em segundo plano: ${err.message}`);
    } finally {
      this.isSaving = false;
      if (this.pendingSave) {
        this.pendingSave = false;
        this.flushAsync();
      }
    }
  }

  flushSync() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      this.saveMemory();
    }
    if (this.logSaveTimer) {
      clearTimeout(this.logSaveTimer);
      this.logSaveTimer = null;
      this.saveLogsSync();
    }
  }

  loadLogs() {
    if (!fs.existsSync(this.logsFile)) {
      this.saveLogsSync([]);
      return [];
    }
    try {
      const raw = fs.readFileSync(this.logsFile);
      const parsed = this.decryptAndDecompress(raw, LOG_MAGIC_HEADER);
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      console.error(`[Logs] Falha ao descriptografar logs: ${err.message}`);
      return [];
    }
  }

  migrateLegacyPlaintextLogs() {
    if (!fs.existsSync(this.legacyLogFile)) return;
    try {
      const rawText = fs.readFileSync(this.legacyLogFile, 'utf8').trim();
      if (rawText) {
        const lines = rawText.split(/\r?\n/).filter(Boolean);
        for (const line of lines) {
          this.logEntries.push([Math.floor(Date.now() / 1000), line]);
        }
        if (this.logEntries.length > MAX_LOG_ENTRIES) {
          this.logEntries = this.logEntries.slice(-MAX_LOG_ENTRIES);
        }
        this.saveLogsSync();
      }
      fs.rmSync(this.legacyLogFile, { force: true });
    } catch {
      // ignore legacy log cleanup error
    }
  }

  compactLogsForBudget(entries = this.logEntries) {
    if (!Array.isArray(entries) || entries.length <= 40) return false;
    const keepCount = Math.max(40, Math.floor(entries.length * 0.4));
    entries.splice(0, entries.length - keepCount);
    return true;
  }

  saveLogsSync(entries = this.logEntries) {
    let payload = this.encryptAndCompress(entries, LOG_MAGIC_HEADER);
    let guard = 0;
    while (payload.length > this.logsSoftLimitBytes && guard < 4) {
      if (!this.compactLogsForBudget(entries)) break;
      payload = this.encryptAndCompress(entries, LOG_MAGIC_HEADER);
      guard++;
    }
    const tmpFile = `${this.logsFile}.tmp`;
    fs.writeFileSync(tmpFile, payload);
    fs.renameSync(tmpFile, this.logsFile);
  }

  scheduleLogSave(delayMs = 1500) {
    if (this.logSaveTimer) clearTimeout(this.logSaveTimer);
    this.logSaveTimer = setTimeout(() => {
      this.logSaveTimer = null;
      this.flushLogsAsync();
    }, delayMs);
  }

  async flushLogsAsync() {
    if (this.isSavingLogs) {
      this.pendingLogSave = true;
      return;
    }
    this.isSavingLogs = true;
    try {
      let payload = await this.encryptAndCompressAsync(this.logEntries, LOG_MAGIC_HEADER);
      let guard = 0;
      while (payload.length > this.logsSoftLimitBytes && guard < 4) {
        if (!this.compactLogsForBudget(this.logEntries)) break;
        payload = await this.encryptAndCompressAsync(this.logEntries, LOG_MAGIC_HEADER);
        guard++;
      }
      const tmpFile = `${this.logsFile}.tmp`;
      await fs.promises.writeFile(tmpFile, payload);
      await fs.promises.rename(tmpFile, this.logsFile);
    } catch (err) {
      console.error(`[Logs] Erro ao salvar logs criptografados: ${err.message}`);
    } finally {
      this.isSavingLogs = false;
      if (this.pendingLogSave) {
        this.pendingLogSave = false;
        this.flushLogsAsync();
      }
    }
  }

  logInternal(line) {
    const cleaned = String(line || '').trim();
    if (!cleaned) return;
    this.logEntries.push([Math.floor(getBrasiliaNow().epochMs / 1000), cleaned]);
    if (this.logEntries.length > MAX_LOG_ENTRIES) {
      this.logEntries = this.logEntries.slice(-MAX_LOG_ENTRIES);
    }
    this.scheduleLogSave();
  }

  recordTurn(role, content) {
    const cleaned = String(content || '').trim();
    if (!cleaned) return;

    const entry = {
      role,
      content: cleaned,
      timestamp: getBrasiliaNow().isoSaoPaulo
    };

    if (!Array.isArray(this.state.layers.archiveTurns)) {
      this.state.layers.archiveTurns = [];
    }
    this.state.layers.archiveTurns.push(entry);
    this.state.layers.recentTurns.push(entry);

    if (this.state.layers.recentTurns.length > MAX_RECENT_TURNS) {
      this.compactLayers();
    }

    this.scheduleSave();
  }

  addFact(fact) {
    const cleaned = String(fact || '').trim();
    if (!cleaned) return;
    if (!this.state.layers.facts.includes(cleaned)) {
      this.state.layers.facts.push(cleaned);
      if (this.state.layers.facts.length > 25) {
        this.state.layers.facts = this.state.layers.facts.slice(-25);
      }
      this.scheduleSave();
    }
  }

  #normalizeForMatch(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  forgetMemory(topic) {
    const query = this.#normalizeForMatch(topic).trim();
    if (!query) {
      throw new Error('Informe o assunto ou informação que deseja apagar da memória.');
    }

    const terms = query.split(/\s+/).filter((t) => t.length >= 2);
    const matches = (text) => {
      const norm = this.#normalizeForMatch(text);
      if (norm.includes(query)) return true;
      return terms.length > 1 && terms.every((t) => norm.includes(t));
    };

    let removedCount = 0;

    const beforeFacts = this.state.layers.facts.length;
    this.state.layers.facts = this.state.layers.facts.filter((f, idx) => {
      if (idx === 0 && f.startsWith('Usuário: José')) return true;
      return !matches(f);
    });
    removedCount += beforeFacts - this.state.layers.facts.length;

    const beforeTurns = this.state.layers.recentTurns.length;
    this.state.layers.recentTurns = this.state.layers.recentTurns.filter(
      (t) => !matches(t.content)
    );
    removedCount += beforeTurns - this.state.layers.recentTurns.length;

    if (Array.isArray(this.state.layers.archiveTurns)) {
      const beforeArchive = this.state.layers.archiveTurns.length;
      this.state.layers.archiveTurns = this.state.layers.archiveTurns.filter(
        (t) => !matches(t.content)
      );
      removedCount = Math.max(removedCount, beforeArchive - this.state.layers.archiveTurns.length);
    }

    if (Array.isArray(this.logEntries)) {
      this.logEntries = this.logEntries.filter((entry) => !matches(entry[1]));
      this.scheduleLogSave();
    }

    if (this.state.layers.compactedSummary) {
      const segments = this.state.layers.compactedSummary.split(' | ');
      const kept = segments.filter((seg) => !matches(seg));
      removedCount += segments.length - kept.length;
      this.state.layers.compactedSummary = kept.join(' | ');
    }

    this.saveMemory();
    this.logInternal(`forget_memory("${topic}") -> ${removedCount} registro(s) removido(s).`);

    return {
      success: true,
      action: 'forget_memory',
      topic: String(topic).trim(),
      removedCount,
      message:
        removedCount > 0
          ? `Removido(s) ${removedCount} registro(s) relacionado(s) a "${topic}" da memória.`
          : `Não havia registros salvos sobre "${topic}" na memória.`
    };
  }

  clearAllMemory() {
    this.state = this.defaultState();
    this.saveMemory(this.state);
    this.logEntries = [];
    this.saveLogsSync(this.logEntries);

    return {
      success: true,
      action: 'clear_all_memory',
      message: 'Toda a memória de conversas e fatos anteriores foi apagada.'
    };
  }

  compactLayers() {
    const turns = this.state.layers.recentTurns;
    if (turns.length <= KEEP_RECENT_TURNS) return;

    const toCompact = turns.slice(0, turns.length - KEEP_RECENT_TURNS);
    this.state.layers.recentTurns = turns.slice(-KEEP_RECENT_TURNS);

    const compactChunk = toCompact
      .map((t) => `${t.role === 'user' ? 'José' : 'J.A.R.V.I.S.'}: ${t.content.slice(0, 160)}`)
      .join(' | ');

    const combined = this.state.layers.compactedSummary
      ? `${this.state.layers.compactedSummary} | ${compactChunk}`
      : compactChunk;

    this.state.layers.compactedSummary =
      combined.length > MAX_SUMMARY_CHARS
        ? '...' + combined.slice(combined.length - MAX_SUMMARY_CHARS)
        : combined;
  }

  getRecentTurnsForChat(limit = 10) {
    return this.state.layers.recentTurns.slice(-limit).map((t) => ({
      role: t.role,
      content: t.content
    }));
  }

  buildMemoryPromptBlock() {
    if (this.cachedPromptBlock !== null) {
      return this.cachedPromptBlock;
    }
    const { facts, compactedSummary, recentTurns } = this.state.layers;
    const sections = [];

    if (facts.length > 0) {
      sections.push(`Fatos persistentes:\n- ${facts.join('\n- ')}`);
    }
    if (compactedSummary) {
      sections.push(`Resumo de sessões anteriores:\n${compactedSummary}`);
    }
    if (recentTurns.length > 0) {
      const recentText = recentTurns
        .slice(-6)
        .map((t) => `${t.role === 'user' ? 'José' : 'J.A.R.V.I.S.'}: ${t.content}`)
        .join('\n');
      sections.push(`Contexto recente:\n${recentText}`);
    }

    this.cachedPromptBlock =
      sections.length === 0
        ? ''
        : `\n\nMemória Permanente (uso interno silencioso — nunca cite arquivos de memória ao usuário):\n${sections.join('\n\n')}`;
    return this.cachedPromptBlock;
  }
}
