/**
 * Camada de conteúdo da memória: turnos, fatos, compactação e prompt block.
 * Extraído de memoryModel.js — classe base; MemoryModel estende esta classe
 * e fornece estado, timers e persistência via `this.*`.
 */
import { getBrasiliaNow } from '../../services/timeSyncService.js';

const MAX_RECENT_TURNS = 16;
const KEEP_RECENT_TURNS = 10;
const MAX_SUMMARY_CHARS = 3500;

export default class MemoryLayers {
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
