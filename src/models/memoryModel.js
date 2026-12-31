import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getBrasiliaNow } from '../services/timeSyncService.js';
import {
  MAGIC_HEADER,
  LOG_MAGIC_HEADER,
  encryptAndCompress as cryptoEncryptAndCompress,
  encryptAndCompressAsync as cryptoEncryptAndCompressAsync,
  decryptAndDecompress as cryptoDecryptAndDecompress
} from './memory/memoryCrypto.js';
import MemoryLayers from './memory/memoryLayers.js';

const MAX_LOG_ENTRIES = 5000;
const DEFAULT_MEMORY_SOFT_LIMIT_BYTES = 256 * 1024;
const DEFAULT_LOGS_SOFT_LIMIT_BYTES = 128 * 1024;

/**
 * Model managing J.A.R.V.I.S. encrypted, Brotli-compressed memory & internal logs in JARVIS_Server/.
 */
export class MemoryModel extends MemoryLayers {
  constructor({
    serverDir,
    workspaceDir,
    secretKeyHex,
    memorySoftLimitBytes = DEFAULT_MEMORY_SOFT_LIMIT_BYTES,
    logsSoftLimitBytes = DEFAULT_LOGS_SOFT_LIMIT_BYTES
  }) {
    super();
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

  encryptAndCompress(obj, magicHeader = MAGIC_HEADER) {
    return cryptoEncryptAndCompress(this.key, obj, magicHeader);
  }

  decryptAndDecompress(buffer, expectedMagic = MAGIC_HEADER) {
    return cryptoDecryptAndDecompress(this.key, buffer, expectedMagic);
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
    return cryptoEncryptAndCompressAsync(this.key, obj, magicHeader);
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

}
