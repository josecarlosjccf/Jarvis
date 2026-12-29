const SAO_PAULO_TZ = 'America/Sao_Paulo';
const SYNC_INTERVAL_MS = 30 * 60 * 1000;

const TIME_SOURCES = [
  {
    url: 'https://aisenseapi.com/services/v1/datetime/America/Sao_Paulo',
    parse: (data) => {
      if (typeof data?.unixtime === 'number') return data.unixtime * 1000;
      if (data?.datetime) return Date.parse(data.datetime);
      return NaN;
    }
  },
  {
    url: 'https://timeapi.io/api/Time/current/zone?timeZone=America/Sao_Paulo',
    parse: (data) => (data?.dateTime ? Date.parse(`${data.dateTime}-03:00`) : NaN)
  },
  {
    url: 'https://gateway.timeapi.world/timezone/America/Sao_Paulo',
    parse: (data) => (data?.datetime ? Date.parse(data.datetime) : NaN)
  }
];

let timeOffsetMs = 0;
let lastSyncAt = null;
let syncTimer = null;

export async function syncBrasiliaTime() {
  for (const src of TIME_SOURCES) {
    try {
      const t0 = Date.now();
      const res = await fetch(src.url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000)
      });
      if (!res.ok) continue;

      const data = await res.json();
      const serverMs = src.parse(data);
      const t1 = Date.now();

      if (Number.isFinite(serverMs) && serverMs > 1700000000000) {
        const midpoint = t0 + Math.floor((t1 - t0) / 2);
        timeOffsetMs = serverMs - midpoint;
        lastSyncAt = new Date(serverMs).toISOString();
        console.log(`[Relógio] Sincronizado (offset: ${timeOffsetMs} ms, America/Sao_Paulo).`);
        return { synced: true, offsetMs: timeOffsetMs, lastSyncAt };
      }
    } catch {
      // try next source silently
    }
  }

  console.warn('[Relógio] Não foi possível sincronizar externamente; usando relógio local em America/Sao_Paulo.');
  return { synced: false, offsetMs: timeOffsetMs, lastSyncAt };
}

export function startTimeSyncScheduler() {
  syncBrasiliaTime();
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(syncBrasiliaTime, SYNC_INTERVAL_MS);
  if (syncTimer.unref) syncTimer.unref();
}

export function getBrasiliaNow() {
  const correctedDate = new Date(Date.now() + timeOffsetMs);

  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: SAO_PAULO_TZ,
    weekday: 'long',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(correctedDate);

  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const hourNum = Number(map.hour || 0);
  let period = 'noite';
  if (hourNum >= 0 && hourNum < 5) period = 'madrugada';
  else if (hourNum >= 5 && hourNum < 12) period = 'manhã';
  else if (hourNum >= 12 && hourNum < 18) period = 'tarde';

  const dateStr = `${map.day}/${map.month}/${map.year}`;
  const timeStr = `${map.hour}:${map.minute}`;
  const timeWithSeconds = `${map.hour}:${map.minute}:${map.second}`;
  const weekday = map.weekday || '';

  return {
    timeZone: SAO_PAULO_TZ,
    epochMs: correctedDate.getTime(),
    offsetMs: timeOffsetMs,
    dateStr,
    timeStr,
    timeWithSeconds,
    weekday,
    period,
    isoSaoPaulo: `${map.year}-${map.month}-${map.day}T${timeWithSeconds}-03:00`,
    promptLine: `Data e hora exata (Brasília, UTC-3): ${weekday}, ${dateStr}, ${timeWithSeconds} (${period}). Use sempre este horário para cumprimentos e respostas.`
  };
}
