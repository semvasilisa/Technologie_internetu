// Wszystkie wywołania API w jednym miejscu. Każda funkcja zwraca { data, source, reason }:
//   source = 'backend' | 'demo', reason = 'mode' | 'missing' | 'offline' | 'error' (dla demo).
// Wszystkie endpointy są zaimplementowane w backendzie (server.js + routes/); opis w API_KONTRAKT.md.
import { ApiError, buildQuery, recentlyOffline, request } from './client.js';
import { demo, DEMO_DEVICES } from './demo.js';
import { getSettings } from '../lib/settings.js';
import { parseDayKey } from '../lib/format.js';
import { normalizeProfile, normalizeSeries } from '../lib/analytics.js';

export const ENDPOINTS = [
  { key: 'devices', method: 'GET', path: '/api/devices', exists: true, owner: 'Osoba 2', label: 'Lista urządzeń' },
  { key: 'readings', method: 'GET', path: '/api/readings/:deviceId', exists: true, owner: 'Osoba 2 / 4', label: 'Pomiary temperatury i wilgotności' },
  { key: 'command', method: 'POST', path: '/api/command', exists: true, owner: 'Osoba 2', label: 'Wysłanie komendy (MQTT …/set)' },
  { key: 'health', method: 'GET', path: '/api/health', exists: true, owner: 'Osoba 2', label: 'Stan backendu, MQTT i bazy' },
  { key: 'state', method: 'GET', path: '/api/state', exists: true, owner: 'Osoba 2', label: 'Ostatni stan urządzeń (cache MQTT)' },
  { key: 'commands', method: 'GET', path: '/api/commands', exists: true, owner: 'Osoba 2 / 4', label: 'Historia komend (command_queue)' },
  { key: 'events', method: 'GET', path: '/api/events', exists: true, owner: 'Osoba 2 / 4', label: 'Zdarzenia: przyciski, obecność, wibracje' },
  { key: 'users', method: 'GET', path: '/api/users', exists: true, owner: 'Osoba 2 / 4 / 6', label: 'Użytkownicy kontroli dostępu (+ POST/PUT/DELETE)' },
  { key: 'accessLogs', method: 'GET', path: '/api/access-logs', exists: true, owner: 'Osoba 4 / 6', label: 'Dziennik dostępu RFID / PIN' },
  { key: 'signals', method: 'GET', path: '/api/access/signals', exists: true, owner: 'Osoba 2 / 6', label: 'Sygnalizacja dostępu (+ PUT)' },
  { key: 'heatReadings', method: 'GET', path: '/api/heatmeter/readings', exists: true, owner: 'Osoba 4 / 5', label: 'Pomiary ciepłomierza' },
  { key: 'heatDaily', method: 'GET', path: '/api/heatmeter/daily', exists: true, owner: 'Osoba 4 / 7', label: 'Dzienne zużycie energii cieplnej' },
  { key: 'heatStatus', method: 'GET', path: '/api/heatmeter/status', exists: true, owner: 'Osoba 5', label: 'Bateria i tryb pracy ciepłomierza' },
  { key: 'powerDaily', method: 'GET', path: '/api/energy/daily', exists: true, owner: 'Osoba 4 / 7', label: 'Dzienne zużycie energii (listwa)' },
  { key: 'automations', method: 'GET', path: '/api/automations', exists: true, owner: 'Osoba 2', label: 'Automatyzacje „Jeżeli → To” (+ POST/PUT/DELETE, /run)' },
  { key: 'analyticsSeries', method: 'GET', path: '/api/analytics/series/env', exists: true, owner: 'Osoba 2 / 4', label: 'Agregaty historyczne: średnia / min / max (env, power, heat)' },
  { key: 'analyticsProfile', method: 'GET', path: '/api/analytics/profile/env', exists: true, owner: 'Osoba 2 / 4', label: 'Profil dobowo-tygodniowy (env, power, heat)' },
];

export const endpointInfo = (key) => ENDPOINTS.find((e) => e.key === key);

// Źródło ostatnio pobranej listy urządzeń – stanów demo nie łączymy z prawdziwymi urządzeniami.
let devicesSource = null;
// To samo dla automatyzacji: reguły z bazy nie mają odpowiedników w danych demo.
let automationsSource = null;

async function resolve(real, fallback) {
  const mode = getSettings().dataMode;
  if (mode === 'demo') return { data: await fallback(), source: 'demo', reason: 'mode' };
  if (mode === 'auto' && recentlyOffline()) return { data: await fallback(), source: 'demo', reason: 'offline' };
  try {
    return { data: await real(), source: 'backend', reason: null };
  } catch (err) {
    // Błędy 4xx (walidacja, brak klucza API, brak rekordu) pokazujemy użytkownikowi – bez podmiany na demo.
    const clientError = err instanceof ApiError && !err.missing && err.status >= 400 && err.status < 500;
    if (mode === 'auto' && err instanceof ApiError && !clientError) {
      const reason = err.missing ? 'missing' : err.offline ? 'offline' : 'error';
      return { data: await fallback(), source: 'demo', reason, error: err };
    }
    throw err;
  }
}

const map = (res, fn) => ({ ...res, data: fn(res.data) });
const toTs = (v) => (typeof v === 'number' ? v : Date.parse(v));
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const asArray = (v) => (Array.isArray(v) ? v : []);
const parseJson = (v) => {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
};
const inRange = (t, { from, to } = {}) => (!from || t >= from) && (!to || t <= to);
const rangeQuery = ({ from, to } = {}, extra = {}) =>
  buildQuery({ from: from ? new Date(from) : null, to: to ? new Date(to) : null, ...extra });
const demoName = (id) => DEMO_DEVICES.find((d) => d.device_id === Number(id))?.friendly_name;

// ---------- normalizacja odpowiedzi ----------

function normReadings(rows, range) {
  return asArray(rows)
    .map((r) => ({
      t: toTs(r.recorded_at ?? r.timestamp ?? r.created_at),
      temperature: num(r.temperature_c ?? r.temperature),
      humidity: num(r.humidity_rh ?? r.humidity),
    }))
    .filter((r) => Number.isFinite(r.t) && inRange(r.t, range))
    .sort((a, b) => a.t - b.t); // backend zwraca DESC – wykresy potrzebują kolejności rosnącej
}

function normState(rows) {
  const out = {};
  const list = Array.isArray(rows) ? rows : Object.entries(rows ?? {}).map(([device_id, v]) => ({ device_id, ...v }));
  for (const r of list) {
    const payload = parseJson(r.payload) ?? {};
    out[r.device_id] = { ...payload, last_seen: r.last_seen ?? payload.last_seen ?? null };
  }
  return out;
}

const normTimed = (rows, range, field = 'recorded_at') =>
  asArray(rows)
    .map((r) => ({ ...r, t: toTs(r[field] ?? r.recorded_at ?? r.created_at ?? r.timestamp) }))
    .filter((r) => Number.isFinite(r.t) && inRange(r.t, range))
    .sort((a, b) => a.t - b.t);

// Wiersz tabeli automations – JSON i flagi mogą przyjść jako tekst / 0-1 (np. ze starszego backendu).
const normAutomation = (r) => ({
  ...r,
  automation_id: Number(r.automation_id),
  is_enabled: r.is_enabled !== false && Number(r.is_enabled) !== 0,
  is_ai_generated: r.is_ai_generated === true || Number(r.is_ai_generated) === 1,
  ai_confidence_score: num(r.ai_confidence_score), // DECIMAL z mysql2 przychodzi jako tekst
  trigger_config: parseJson(r.trigger_config) ?? {},
  action_config: parseJson(r.action_config) ?? {},
});

// Gdy lista reguł przyszła z backendu, zapis / uruchomienie też idzie tylko do backendu
// (np. 503 „MQTT niepołączony” pokazujemy wprost, zamiast zapisywać w danych demo).
function resolveAutomation(real, fallback) {
  if (automationsSource === 'backend' && getSettings().dataMode !== 'demo') {
    return real().then((data) => ({ data, source: 'backend', reason: null }));
  }
  return resolve(real, fallback);
}

const normDaily = (rows, range) =>
  asArray(rows)
    .map((r) => ({ ...r, t: parseDayKey(String(r.day).slice(0, 10)), energy_kwh: num(r.energy_kwh) }))
    .filter((r) => Number.isFinite(r.t) && (!range?.from || r.t >= new Date(range.from).setHours(0, 0, 0, 0)) && (!range?.to || r.t <= range.to))
    .sort((a, b) => a.t - b.t);

// ---------- API ----------

export const api = {
  async devices() {
    const res = await resolve(async () => asArray(await request('/api/devices')), demo.devices);
    devicesSource = res.source;
    return res;
  },

  async readings(deviceId, range = {}) {
    const res = await resolve(
      () => request(`/api/readings/${encodeURIComponent(deviceId)}${rangeQuery(range)}`),
      () => demo.readings(deviceId, range),
    );
    return map(res, (rows) => normReadings(rows, range));
  },

  async state() {
    const res = await resolve(() => request('/api/state'), () => (devicesSource === 'backend' ? [] : demo.state()));
    return map(res, normState);
  },

  command(device, payload, commandType = 'set') {
    return resolve(
      () =>
        request('/api/command', {
          method: 'POST',
          body: { device_id: device.id, command_type: commandType, payload, ieee_address: device.ieee },
        }),
      () => demo.command({ device_id: device.id, command_type: commandType, payload }),
    );
  },

  async commands(limit = 50) {
    const res = await resolve(() => request(`/api/commands${buildQuery({ limit })}`), () => demo.commands({ limit }));
    return map(res, (rows) => normTimed(rows, {}, 'created_at').map((c) => ({ ...c, payload: parseJson(c.payload) })).reverse());
  },

  async events(range = {}, filters = {}) {
    const res = await resolve(
      () => request(`/api/events${rangeQuery(range, filters)}`),
      () => demo.events({ ...range, ...filters }),
    );
    return map(res, (rows) =>
      normTimed(rows, range).map((e) => ({ ...e, device_name: e.device_name ?? (res.source === 'demo' ? demoName(e.device_id) : null) })),
    );
  },

  users() {
    return resolve(async () => asArray(await request('/api/users')), demo.users);
  },

  createUser(body) {
    return resolve(() => request('/api/users', { method: 'POST', body }), () => demo.createUser(body));
  },

  updateUser(id, body) {
    return resolve(() => request(`/api/users/${encodeURIComponent(id)}`, { method: 'PUT', body }), () => demo.updateUser(id, body));
  },

  deleteUser(id) {
    return resolve(() => request(`/api/users/${encodeURIComponent(id)}`, { method: 'DELETE' }), () => demo.deleteUser(id));
  },

  async accessLogs(range = {}, filters = {}) {
    const res = await resolve(
      () => request(`/api/access-logs${rangeQuery(range, filters)}`),
      () => demo.accessLogs({ ...range, ...filters }),
    );
    return map(res, (rows) =>
      normTimed(rows, range).filter((l) => (!filters.user_id || Number(l.user_id) === Number(filters.user_id)) && (!filters.result || l.result === filters.result)),
    );
  },

  signals() {
    return resolve(() => request('/api/access/signals'), demo.signals);
  },

  saveSignals(body) {
    return resolve(() => request('/api/access/signals', { method: 'PUT', body }), () => demo.saveSignals(body));
  },

  async heatReadings(range = {}) {
    const res = await resolve(() => request(`/api/heatmeter/readings${rangeQuery(range)}`), () => demo.heatReadings(range));
    return map(res, (rows) =>
      normTimed(rows, range).map((r) => ({
        t: r.t,
        supply: num(r.supply_temp_c),
        return: num(r.return_temp_c),
        flow: num(r.flow_m3h),
        power: num(r.power_kw),
        energy: num(r.energy_kwh),
      })),
    );
  },

  async heatDaily(range = {}) {
    const res = await resolve(() => request(`/api/heatmeter/daily${rangeQuery(range)}`), () => demo.heatDaily(range));
    return map(res, (rows) => normDaily(rows, range));
  },

  heatStatus() {
    return resolve(() => request('/api/heatmeter/status'), demo.heatStatus);
  },

  async powerDaily(range = {}, deviceId) {
    const res = await resolve(
      () => request(`/api/energy/daily${rangeQuery(range, { device_id: deviceId })}`),
      () => demo.powerDaily(range),
    );
    return map(res, (rows) => normDaily(rows, range));
  },

  health() {
    return resolve(() => request('/api/health'), demo.health);
  },

  async automations() {
    const res = await resolve(async () => asArray(await request('/api/automations')), demo.automations);
    automationsSource = res.source;
    return map(res, (rows) => rows.map(normAutomation));
  },

  async createAutomation(body) {
    const res = await resolveAutomation(() => request('/api/automations', { method: 'POST', body }), () => demo.createAutomation(body));
    return map(res, (r) => (r ? normAutomation(r) : r));
  },

  async updateAutomation(id, body) {
    const res = await resolveAutomation(
      () => request(`/api/automations/${encodeURIComponent(id)}`, { method: 'PUT', body }),
      () => demo.updateAutomation(id, body),
    );
    return map(res, (r) => (r ? normAutomation(r) : r));
  },

  deleteAutomation(id) {
    return resolveAutomation(() => request(`/api/automations/${encodeURIComponent(id)}`, { method: 'DELETE' }), () => demo.deleteAutomation(id));
  },

  // „Uruchom teraz” – backend wykonuje akcję reguły od razu (bez czekania na warunek).
  runAutomation(id) {
    return resolveAutomation(() => request(`/api/automations/${encodeURIComponent(id)}/run`, { method: 'POST' }), () => demo.runAutomation(id));
  },

  // Agregaty historyczne liczone w bazie. source: 'env' | 'power' | 'heat'; bucket: 'auto' albo sekundy (60…86400).
  async analyticsSeries(source, range = {}, { deviceIds = [], bucket = 'auto' } = {}) {
    const extra = { device_id: deviceIds.join(','), bucket: bucket === 'auto' ? null : bucket };
    const res = await resolve(
      () => request(`/api/analytics/series/${encodeURIComponent(source)}${rangeQuery(range, extra)}`),
      () => demo.analyticsSeries(source, range, { deviceIds, bucket }),
    );
    return map(res, (body) => normalizeSeries(source, body));
  },

  async analyticsProfile(source, range = {}, { deviceIds = [] } = {}) {
    const res = await resolve(
      () => request(`/api/analytics/profile/${encodeURIComponent(source)}${rangeQuery(range, { device_id: deviceIds.join(',') })}`),
      () => demo.analyticsProfile(source, range, { deviceIds }),
    );
    return map(res, (body) => normalizeProfile(source, body));
  },

  // Temperatura zewnętrzna w trybie demo pochodzi z generatora (spójna z danymi ciepłomierza).
  demoOutdoor() {
    return demo.outdoorDaily();
  },
};

// Sprawdza, które endpointy odpowiadają (Ustawienia → Pokrycie API). Tylko zapytania GET.
export async function probeEndpoints(sampleDeviceId) {
  const results = [];
  for (const ep of ENDPOINTS) {
    if (ep.method !== 'GET') {
      results.push({ ...ep, status: 'skipped' });
      continue;
    }
    const path = ep.path.replace(':deviceId', encodeURIComponent(sampleDeviceId ?? 1));
    const started = performance.now();
    try {
      await request(path, { timeout: 5000 });
      results.push({ ...ep, status: 'ok', ms: Math.round(performance.now() - started) });
    } catch (err) {
      const status = err.missing ? 'missing' : err.offline ? 'offline' : err.status === 401 ? 'unauthorized' : 'error';
      results.push({ ...ep, status, message: err.message });
    }
  }
  return results;
}
