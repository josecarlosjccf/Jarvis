import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getBrasiliaNow } from '../services/timeSyncService.js';

const TIMERS_FILE = 'timers.json';

/**
 * Model de timers reais e persistentes.
 * Salva o estado em JARVIS_Server/timers/timers.json para sobreviver a
 * reinícios do servidor. Usa a hora sincronizada (timeSyncService).
 */
export class TimerModel {
  constructor({ serverDir }) {
    this.dir = path.join(path.resolve(serverDir), 'timers');
    this.file = path.join(this.dir, TIMERS_FILE);
    fs.mkdirSync(this.dir, { recursive: true });
    this.timers = this.#load();
  }

  #load() {
    try {
      if (!fs.existsSync(this.file)) return [];
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  #save() {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.timers, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  #nowMs() {
    return getBrasiliaNow().epochMs;
  }

  create({ label = '', seconds }) {
    const durationSec = Math.round(Number(seconds));
    if (!Number.isFinite(durationSec) || durationSec < 1) {
      throw new Error('Duração inválida: informe um valor em segundos maior que zero.');
    }
    if (durationSec > 24 * 60 * 60) {
      throw new Error('Duração máxima permitida: 24 horas.');
    }

    const now = this.#nowMs();
    const timer = {
      id: crypto.randomBytes(4).toString('hex'),
      label: String(label || '').trim().slice(0, 80),
      durationSec,
      endsAt: now + durationSec * 1000,
      createdAt: now,
      status: 'active'
    };
    this.timers.push(timer);
    this.#save();
    return timer;
  }

  list() {
    const now = this.#nowMs();
    return this.timers
      .filter((t) => t.status === 'active' && t.endsAt > now)
      .map((t) => ({
        id: t.id,
        label: t.label,
        durationSec: t.durationSec,
        remainingSec: Math.max(0, Math.ceil((t.endsAt - now) / 1000)),
        endsAt: t.endsAt
      }))
      .sort((a, b) => a.endsAt - b.endsAt);
  }

  findActive(idOrIndex) {
    const active = this.timers.filter((t) => t.status === 'active');
    if (idOrIndex === undefined || idOrIndex === null || idOrIndex === '') {
      return active.length === 1 ? active[0] : null;
    }
    const byId = active.find((t) => t.id === String(idOrIndex));
    if (byId) return byId;
    const idx = parseInt(idOrIndex, 10);
    if (Number.isFinite(idx) && idx >= 1 && idx <= active.length) {
      // índice baseado em 1 conforme ordem de criação
      const sorted = [...active].sort((a, b) => a.createdAt - b.createdAt);
      return sorted[idx - 1];
    }
    return null;
  }

  cancel(idOrIndex) {
    const timer = this.findActive(idOrIndex);
    if (!timer) {
      throw new Error('Timer não encontrado ou já finalizado.');
    }
    timer.status = 'cancelled';
    this.#save();
    return timer;
  }

  /**
   * Verifica timers expirados. Retorna os que terminaram nesta verificação
   * e os marca como 'done' (persistido).
   */
  collectExpired() {
    const now = this.#nowMs();
    const finished = [];
    let dirty = false;
    for (const t of this.timers) {
      if (t.status === 'active' && t.endsAt <= now) {
        t.status = 'done';
        finished.push(t);
        dirty = true;
      }
    }
    if (dirty) this.#save();
    return finished;
  }

  /** Remove timers finalizados/cancelados antigos (limpeza). */
  prune(olderThanMs = 24 * 60 * 60 * 1000) {
    const now = this.#nowMs();
    const before = this.timers.length;
    this.timers = this.timers.filter(
      (t) => t.status === 'active' || now - (t.endsAt || t.createdAt) < olderThanMs
    );
    if (this.timers.length !== before) this.#save();
  }
}
