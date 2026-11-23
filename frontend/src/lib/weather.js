// Temperatura zewnętrzna z Open-Meteo (bez klucza API) – do korelacji ze zużyciem energii cieplnej.
import { dayKey } from './format.js';

const cache = new Map();

// Zwraca Map<RRRR-MM-DD, średnia temperatura dobowa> dla ostatnich `days` dni.
export async function fetchOutdoorDaily({ lat, lon }, days = 31) {
  const key = `${lat},${lon},${days}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 30 * 60e3) return hit.data;

  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', lat);
  url.searchParams.set('longitude', lon);
  url.searchParams.set('daily', 'temperature_2m_max,temperature_2m_min');
  url.searchParams.set('current', 'temperature_2m');
  url.searchParams.set('past_days', Math.min(92, days));
  url.searchParams.set('forecast_days', 1);
  url.searchParams.set('timezone', 'Europe/Warsaw');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`Open-Meteo: HTTP ${res.status}`);
    const json = await res.json();
    const map = new Map();
    json.daily.time.forEach((day, i) => {
      const max = json.daily.temperature_2m_max[i];
      const min = json.daily.temperature_2m_min[i];
      if (max !== null && min !== null) map.set(day, (max + min) / 2);
    });
    const data = { daily: map, current: json.current?.temperature_2m ?? null, source: 'open-meteo' };
    cache.set(key, { at: Date.now(), data });
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export const todayKey = () => dayKey(Date.now());
