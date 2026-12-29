import crypto from 'node:crypto';
import { getBrasiliaNow } from '../services/timeSyncService.js';

/**
 * In-memory real-time timer model (Map + real setTimeout per timer).
 * Does NOT persist to disk; all timers are cleared on server shutdown (SIGINT/SIGTERM).
 */
export class TimerModel {
  constructor() {
    this.timers = new Map();
    this.onExpire = null;

    const cleanup = () => this.clearAll();
    process.once('SIGINT', cleanup);
    process.once('SIGTERM', cleanup);
  }

  setExpireHandler(fn) {
    this.onExpire = fn;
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

    const id = crypto.randomBytes(4).toString('hex');
    const now = this.#nowMs();
    const endsAt = now + durationSec * 1000;
    const cleanLabel = String(label || '').trim().slice(0, 80);

    const handle = setTimeout(() => {
      const entry = this.timers.get(id);
      if (!entry) return;
      this.timers.delete(id);
      if (this.onExpire) {
        this.onExpire({
          id: entry.id,
          label: entry.label,
          durationSec: entry.durationSec,
          endsAt: entry.endsAt
        });
      }
    }, durationSec * 1000);

    if (handle.unref) handle.unref();

    const timer = {
      id,
      label: cleanLabel,
      durationSec,
      endsAt,
      createdAt: now,
      handle
    };
    this.timers.set(id, timer);

    return { id, label: cleanLabel, durationSec, endsAt, createdAt: now };
  }

  list() {
    const now = this.#nowMs();
    return Array.from(this.timers.values())
      .map((t) => ({
        id: t.id,
        label: t.label,
        durationSec: t.durationSec,
        remainingSec: Math.max(0, Math.ceil((t.endsAt - now) / 1000)),
        endsAt: t.endsAt
      }))
      .sort((a, b) => a.endsAt - b.endsAt);
  }

  cancel(idOrIndex) {
    const active = Array.from(this.timers.values()).sort((a, b) => a.createdAt - b.createdAt);
    let target = null;

    if (idOrIndex === undefined || idOrIndex === null || idOrIndex === '') {
      if (active.length === 1) target = active[0];
    } else if (this.timers.has(String(idOrIndex))) {
      target = this.timers.get(String(idOrIndex));
    } else {
      const idx = parseInt(idOrIndex, 10);
      if (Number.isFinite(idx) && idx >= 1 && idx <= active.length) {
        target = active[idx - 1];
      }
    }

    if (!target) {
      throw new Error('Timer não encontrado ou já finalizado.');
    }

    clearTimeout(target.handle);
    this.timers.delete(target.id);
    return { id: target.id, label: target.label, durationSec: target.durationSec };
  }

  clearAll() {
    for (const t of this.timers.values()) {
      clearTimeout(t.handle);
    }
    this.timers.clear();
  }
}
