import { getBrasiliaNow } from '../services/timeSyncService.js';

function fmtRemaining(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}min`;
  if (m > 0) return `${m}min ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

function fmtDuration(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const parts = [];
  if (h) parts.push(`${h} hora${h > 1 ? 's' : ''}`);
  if (m) parts.push(`${m} minuto${m > 1 ? 's' : ''}`);
  if (s || parts.length === 0) parts.push(`${s} segundo${s !== 1 ? 's' : ''}`);
  return parts.join(' e ');
}

/**
 * Controller for in-memory real-time timers (setTimeout-driven, zero disk persistence).
 */
export function createTimerController({ timerModel, hub, systemModel = null }) {
  function onTimerExpired(timer) {
    const label = timer.label ? ` de ${timer.label}` : '';
    const text = `O timer${label} terminou. Deseja algo mais?`;
    console.log(`[Timer] Disparado: ${timer.label || timer.id} (${timer.durationSec}s)`);
    systemModel?.closeClockAlarm().catch(() => {});
    hub?.broadcast({ jarvisTimerAlert: { id: timer.id, label: timer.label, durationSec: timer.durationSec } });
    if (hub?.speakPriority) hub.speakPriority(text);
    else hub?.broadcast({ jarvisSpeak: { text } });
  }

  return {
    start() {
      timerModel.setExpireHandler(onTimerExpired);
    },

    async criarTimer(args = {}) {
      try {
        let seconds = Number(args.segundos ?? args.seconds ?? args.duracao_segundos);
        if (!Number.isFinite(seconds) || seconds <= 0) {
          if (args.quantidade && args.unidade) {
            const q = Number(args.quantidade);
            const u = String(args.unidade).toLowerCase();
            const mult = u.startsWith('h') ? 3600 : u.startsWith('m') ? 60 : 1;
            seconds = q * mult;
          }
        }
        const label = String(args.rotulo ?? args.label ?? args.nome ?? '').trim();
        const timer = timerModel.create({ label, seconds });
        systemModel?.openSystemClock().catch(() => {});
        return {
          success: true,
          action: 'criar_timer',
          id: timer.id,
          durationSec: timer.durationSec,
          remainingSec: timer.durationSec,
          message: `Timer${label ? ` de ${label}` : ''} iniciado por ${fmtDuration(timer.durationSec)}.`
        };
      } catch (err) {
        return { success: false, action: 'criar_timer', error: err.message || String(err) };
      }
    },

    async listarTimers() {
      try {
        const timers = timerModel.list();
        if (timers.length === 0) {
          return { success: true, action: 'listar_timers', timers: [], message: 'Não há timers ativos no momento.' };
        }
        const lines = timers.map(
          (t, i) => `${i + 1}. ${t.label || 'Timer'} — restam ${fmtRemaining(t.remainingSec)}`
        );
        return {
          success: true,
          action: 'listar_timers',
          timers,
          message: `Timers ativos:\n${lines.join('\n')}`
        };
      } catch (err) {
        return { success: false, action: 'listar_timers', error: err.message || String(err) };
      }
    },

    async cancelarTimer(args = {}) {
      try {
        const idOrIndex = args.id ?? args.timer_id ?? args.indice ?? args.index;
        const timer = timerModel.cancel(idOrIndex);
        return {
          success: true,
          action: 'cancelar_timer',
          id: timer.id,
          message: `Timer${timer.label ? ` de ${timer.label}` : ''} cancelado.`
        };
      } catch (err) {
        return { success: false, action: 'cancelar_timer', error: err.message || String(err) };
      }
    },

    snapshot() {
      return {
        now: getBrasiliaNow().isoSaoPaulo,
        timers: timerModel.list().map((t) => ({ ...t, remainingLabel: fmtRemaining(t.remainingSec) }))
      };
    }
  };
}
