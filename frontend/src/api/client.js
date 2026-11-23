// Niskopoziomowa komunikacja HTTP z backendem (Express, server.js).
import { getSettings } from '../lib/settings.js';

export class ApiError extends Error {
  constructor(message, { status = null, endpoint = '', missing = false, offline = false } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.endpoint = endpoint;
    this.missing = missing; // 404 – endpoint jeszcze nie istnieje w backendzie
    this.offline = offline; // brak połączenia / timeout
  }
}

// Po wykryciu braku połączenia kolejne zapytania w trybie „Automatycznym” przez chwilę od razu
// korzystają z danych demo (Windows potrafi czekać ~2 s na odrzucone połączenie z localhost).
let offlineUntil = 0;
export const recentlyOffline = () => Date.now() < offlineUntil;

export function apiBase() {
  return (getSettings().apiUrl ?? '').trim().replace(/\/+$/, '');
}

export function buildQuery(params = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    q.set(k, v instanceof Date ? v.toISOString() : String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

export async function request(path, { method = 'GET', body, timeout = 8000, base = apiBase() } = {}) {
  const endpoint = `${method} ${path.split('?')[0]}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const apiKey = getSettings().apiKey;
  if (apiKey) headers['X-API-Key'] = apiKey; // opcjonalny klucz API (API_KEY w .env backendu)
  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch (err) {
    const timedOut = err?.name === 'AbortError';
    if (base === apiBase()) offlineUntil = Date.now() + 10e3;
    throw new ApiError(timedOut ? 'Backend nie odpowiedział w wymaganym czasie' : 'Brak połączenia z backendem', {
      endpoint,
      offline: true,
    });
  } finally {
    clearTimeout(timer);
  }
  if (base === apiBase()) offlineUntil = 0;

  if (!res.ok) {
    let msg = '';
    try {
      msg = (await res.json())?.error ?? '';
    } catch {
      // odpowiedź nie jest JSON-em (np. domyślna strona 404 Expressa)
    }
    // 404 bez komunikatu JSON = trasy nie ma w backendzie; 404 z komunikatem = np. brak takiego urządzenia
    if (res.status === 404 && !msg) {
      throw new ApiError(`Backend nie udostępnia jeszcze ${endpoint}`, { status: 404, endpoint, missing: true });
    }
    if (res.status === 401 && !msg) msg = 'Wymagany klucz API – wpisz go w Ustawieniach';
    throw new ApiError(msg || `Błąd serwera (HTTP ${res.status})`, { status: res.status, endpoint });
  }
  if (res.status === 204) return null;
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError('Backend zwrócił odpowiedź, która nie jest JSON-em', { status: res.status, endpoint });
  }
}

// Sprawdzenie połączenia (topbar, Ustawienia). Endpoint /api/health jest opcjonalny –
// gdy go brak, wystarcza odpowiedź z /api/devices.
export async function checkConnection(base = apiBase()) {
  const started = performance.now();
  try {
    const health = await request('/api/health', { base, timeout: 5000 });
    return { status: health?.db === 'error' || health?.mqtt === 'disconnected' ? 'degraded' : 'online', latency: Math.round(performance.now() - started), health };
  } catch (err) {
    if (err.offline) return { status: 'offline', error: err };
  }
  try {
    await request('/api/devices', { base, timeout: 5000 });
    return { status: 'online', latency: Math.round(performance.now() - started), health: null };
  } catch (err) {
    return { status: err.offline ? 'offline' : 'degraded', error: err, latency: Math.round(performance.now() - started) };
  }
}
