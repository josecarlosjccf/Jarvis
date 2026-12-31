import { getBrasiliaNow } from '../services/timeSyncService.js';
import { httpAgent } from '../services/httpDispatcher.js';
import { runPython } from '../services/pythonBridge.js';

const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const CACHE_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;

const cache = new Map(); // key -> { ts, data }

/**
 * Mapeamento de códigos WMO Weather interpretation -> descrição em pt-BR + ícone.
 */
const WMO_MAP = {
  0: { label: 'Céu limpo', icon: '☀️' },
  1: { label: 'Predominância de sol', icon: '🌤️' },
  2: { label: 'Parcialmente nublado', icon: '⛅' },
  3: { label: 'Nublado', icon: '☁️' },
  45: { label: 'Nevoeiro', icon: '🌫️' },
  48: { label: 'Nevoeiro com geada', icon: '🌫️' },
  51: { label: 'Garoa leve', icon: '🌦️' },
  53: { label: 'Garoa', icon: '🌦️' },
  55: { label: 'Garoa forte', icon: '🌧️' },
  56: { label: 'Garoa congelante', icon: '🌧️' },
  57: { label: 'Garoa congelante forte', icon: '🌧️' },
  61: { label: 'Chuva leve', icon: '🌦️' },
  63: { label: 'Chuva moderada', icon: '🌧️' },
  65: { label: 'Chuva forte', icon: '🌧️' },
  66: { label: 'Chuva congelante', icon: '🌧️' },
  67: { label: 'Chuva congelante forte', icon: '🌧️' },
  71: { label: 'Neve leve', icon: '🌨️' },
  73: { label: 'Neve', icon: '🌨️' },
  75: { label: 'Neve forte', icon: '🌨️' },
  77: { label: 'Grãos de neve', icon: '🌨️' },
  80: { label: 'Pancadas de chuva leves', icon: '🌦️' },
  81: { label: 'Pancadas de chuva', icon: '🌧️' },
  82: { label: 'Pancadas de chuva fortes', icon: '⛈️' },
  85: { label: 'Pancadas de neve leves', icon: '🌨️' },
  86: { label: 'Pancadas de neve fortes', icon: '🌨️' },
  95: { label: 'Trovoada', icon: '⛈️' },
  96: { label: 'Trovoada com granizo', icon: '⛈️' },
  99: { label: 'Trovoada com granizo forte', icon: '⛈️' }
};

export function describeWeatherCode(code) {
  const entry = WMO_MAP[Number(code)];
  return entry || { label: 'Condição variável', icon: '🌡️' };
}

function weekdayShortPt(dateStr) {
  // dateStr vem como 'YYYY-MM-DD' da API; monta Date em UTC para evitar shift de fuso.
  const d = new Date(`${dateStr}T12:00:00Z`);
  const names = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  return names[d.getUTCDay()];
}

async function geocodeCity(city) {
  const url = `${GEOCODING_URL}?name=${encodeURIComponent(city)}&count=1&language=pt&format=json`;
  const res = await fetch(url, { dispatcher: httpAgent,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Geocodificação falhou (HTTP ${res.status}).`);
  const data = await res.json();
  const hit = data?.results?.[0];
  if (!hit) throw new Error(`Cidade "${city}" não encontrada.`);
  return {
    name: hit.name,
    admin1: hit.admin1 || '',
    country: hit.country || '',
    latitude: hit.latitude,
    longitude: hit.longitude,
    timezone: hit.timezone || 'auto'
  };
}

async function fetchForecast(lat, lon) {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current:
      'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m',
    daily:
      'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code',
    timezone: 'America/Sao_Paulo',
    forecast_days: '4'
  });
  const res = await fetch(`${FORECAST_URL}?${params.toString()}`, {
    dispatcher: httpAgent,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`Previsão falhou (HTTP ${res.status}).`);
  return res.json();
}

export class WeatherModel {
  constructor({ defaultCity = 'São Paulo' } = {}) {
    this.defaultCity = defaultCity;
  }

  async getWeather(city) {
    const targetCity = String(city || '').trim() || this.defaultCity;
    const cacheKey = targetCity.toLowerCase();
    const cached = cache.get(cacheKey);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return { ...cached.data, cached: true };
    }

    // Motor primário: weather_api.py faz geocoding + previsão (Open-Meteo)
    // e retorna o resultado já estruturado. Fallback: pipeline JS abaixo.
    try {
      const py = await runPython('weather_api.py', { city: targetCity }, { timeoutMs: 25000 });
      if (py?.ok && py.success) {
        const result = { ...py };
        delete result.ok;
        delete result.engine;
        result.fetchedAt = result.fetchedAt || getBrasiliaNow().isoSaoPaulo;
        cache.set(cacheKey, { ts: Date.now(), data: result });
        if (cache.size > 40) {
          const oldest = cache.keys().next().value;
          cache.delete(oldest);
        }
        return { ...result, cached: false };
      }
    } catch {
      // segue para o pipeline JS
    }

    const geo = await geocodeCity(targetCity);
    const fx = await fetchForecast(geo.latitude, geo.longitude);

    const cur = fx.current || {};
    const daily = fx.daily || {};
    const curDesc = describeWeatherCode(cur.weather_code);

    const days = (daily.time || []).map((date, i) => {
      const d = describeWeatherCode(daily.weather_code?.[i]);
      return {
        date,
        weekday: weekdayShortPt(date),
        tMin: Math.round(daily.temperature_2m_min?.[i] ?? 0),
        tMax: Math.round(daily.temperature_2m_max?.[i] ?? 0),
        precipProb: Math.round(daily.precipitation_probability_max?.[i] ?? 0),
        label: d.label,
        icon: d.icon
      };
    });

    const result = {
      success: true,
      action: 'consultar_clima',
      city: geo.name + (geo.admin1 ? `, ${geo.admin1}` : ''),
      country: geo.country,
      temperature: Math.round(cur.temperature_2m ?? 0),
      feelsLike: Math.round(cur.apparent_temperature ?? cur.temperature_2m ?? 0),
      humidity: Math.round(cur.relative_humidity_2m ?? 0),
      windKmh: Math.round(cur.wind_speed_10m ?? 0),
      weatherCode: cur.weather_code ?? null,
      condition: curDesc.label,
      icon: curDesc.icon,
      daily: days,
      fetchedAt: getBrasiliaNow().isoSaoPaulo,
      message: `${geo.name}: ${Math.round(cur.temperature_2m ?? 0)}°C, ${curDesc.label.toLowerCase()}, sensação de ${Math.round(cur.apparent_temperature ?? 0)}°C.`
    };

    cache.set(cacheKey, { ts: Date.now(), data: result });
    if (cache.size > 40) {
      const oldest = cache.keys().next().value;
      cache.delete(oldest);
    }
    return { ...result, cached: false };
  }
}
