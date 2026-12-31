#!/usr/bin/env python3
"""weather_api.py — clima via Open-Meteo (geocoding + previsão), tudo em Python.

stdin:  {"city": "São Paulo"}
stdout: mesmo shape do weatherModel.js (success, action, city, country,
        temperature, feelsLike, humidity, windKmh, weatherCode, condition,
        icon, daily[], message) ou {"ok": false, "error": "..."}
"""
import json
import math
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone, timedelta

# Windows: stdout cp1252 não imprime emoji/acentos; SSL do urllib precisa do certifi.
try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass
try:
    import ssl as _ssl
    import certifi as _certifi
    SSL_CONTEXT = _ssl.create_default_context(cafile=_certifi.where())
except Exception:
    SSL_CONTEXT = None


TIMEOUT = 8
GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search'
FORECAST_URL = 'https://api.open-meteo.com/v1/forecast'

WMO_MAP = {
    0: ('Céu limpo', '☀️'), 1: ('Predominância de sol', '🌤️'),
    2: ('Parcialmente nublado', '⛅'), 3: ('Nublado', '☁️'),
    45: ('Nevoeiro', '🌫️'), 48: ('Nevoeiro com geada', '🌫️'),
    51: ('Garoa leve', '🌦️'), 53: ('Garoa', '🌦️'), 55: ('Garoa forte', '🌧️'),
    56: ('Garoa congelante', '🌧️'), 57: ('Garoa congelante forte', '🌧️'),
    61: ('Chuva leve', '🌦️'), 63: ('Chuva moderada', '🌧️'), 65: ('Chuva forte', '🌧️'),
    66: ('Chuva congelante', '🌧️'), 67: ('Chuva congelante forte', '🌧️'),
    71: ('Neve leve', '🌨️'), 73: ('Neve', '🌨️'), 75: ('Neve forte', '🌨️'),
    77: ('Grãos de neve', '🌨️'),
    80: ('Pancadas de chuva leves', '🌦️'), 81: ('Pancadas de chuva', '🌧️'),
    82: ('Pancadas de chuva fortes', '⛈️'),
    85: ('Pancadas de neve leves', '🌨️'), 86: ('Pancadas de neve fortes', '🌨️'),
    95: ('Trovoada', '⛈️'), 96: ('Trovoada com granizo', '⛈️'),
    99: ('Trovoada com granizo forte', '⛈️'),
}
WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']


def http_json(url):
    req = urllib.request.Request(url, headers={'Accept': 'application/json'})
    with urllib.request.urlopen(req, context=SSL_CONTEXT, timeout=TIMEOUT) as resp:
        return json.loads(resp.read().decode('utf-8', errors='replace'))


def rnd(v, default=0):
    try:
        return int(round(float(v)))
    except Exception:
        return default


def main():
    try:
        payload = json.loads(sys.stdin.read() or '{}')
    except Exception:
        payload = {}
    city = str(payload.get('city') or '').strip() or 'São Paulo'

    try:
        geo_url = (f'{GEOCODING_URL}?name={urllib.parse.quote(city)}'
                   '&count=1&language=pt&format=json')
        geo_data = http_json(geo_url)
        hit = (geo_data.get('results') or [None])[0]
        if not hit:
            print(json.dumps({'ok': False, 'error': f'Cidade "{city}" não encontrada.'}))
            return

        params = urllib.parse.urlencode({
            'latitude': hit['latitude'],
            'longitude': hit['longitude'],
            'current': 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m',
            'daily': 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code',
            'timezone': 'America/Sao_Paulo',
            'forecast_days': '4',
        })
        fx = http_json(f'{FORECAST_URL}?{params}')

        cur = fx.get('current') or {}
        daily = fx.get('daily') or {}
        code = cur.get('weather_code')
        label, icon = WMO_MAP.get(int(code) if code is not None else -1, ('Condição variável', '🌡️'))

        days = []
        for i, date in enumerate(daily.get('time') or []):
            try:
                wd = datetime.strptime(date, '%Y-%m-%d').date()
                weekday = WEEKDAYS[wd.weekday()] if wd.weekday() < 6 else 'dom'
                # weekday(): seg=0..dom=6 -> mapeia para dom,seg,...
                weekday = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'][wd.weekday()]
            except Exception:
                weekday = ''
            dcode = (daily.get('weather_code') or [None] * (i + 1))[i]
            dl, di = WMO_MAP.get(int(dcode) if dcode is not None else -1, ('Condição variável', '🌡️'))
            days.append({
                'date': date,
                'weekday': weekday,
                'tMin': rnd((daily.get('temperature_2m_min') or [0] * (i + 1))[i]),
                'tMax': rnd((daily.get('temperature_2m_max') or [0] * (i + 1))[i]),
                'precipProb': rnd((daily.get('precipitation_probability_max') or [0] * (i + 1))[i]),
                'label': dl,
                'icon': di,
            })

        temp = rnd(cur.get('temperature_2m'))
        feels = rnd(cur.get('apparent_temperature', cur.get('temperature_2m')))
        city_name = hit.get('name') or city
        admin1 = hit.get('admin1') or ''
        country = hit.get('country') or ''
        tz = timezone(timedelta(hours=-3))
        fetched_at = datetime.now(tz).isoformat(timespec='seconds')

        print(json.dumps({
            'ok': True,
            'success': True,
            'action': 'consultar_clima',
            'city': city_name + (f', {admin1}' if admin1 else ''),
            'country': country,
            'temperature': temp,
            'feelsLike': feels,
            'humidity': rnd(cur.get('relative_humidity_2m')),
            'windKmh': rnd(cur.get('wind_speed_10m')),
            'weatherCode': code,
            'condition': label,
            'icon': icon,
            'daily': days,
            'fetchedAt': fetched_at,
            'message': f'{city_name}: {temp}°C, {label.lower()}, sensação de {feels}°C.',
            'engine': 'python-openmeteo',
        }, ensure_ascii=False))
    except Exception as e:
        print(json.dumps({'ok': False, 'error': str(e)[:300]}))


if __name__ == '__main__':
    main()
