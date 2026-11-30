// Dane demonstracyjne – odwzorowują sprzęt z laboratorium i kształt odpowiedzi z API_KONTRAKT.md.
// Generowane deterministycznie przy pierwszym użyciu; zmiany (użytkownicy, sygnalizacja) zapisywane w localStorage.
import { DEFAULT_SIGNALS, ROLES } from '../lib/access.js';
import { dayKey, parseDayKey } from '../lib/format.js';
import { pickBucket, SERIES_SOURCES } from '../lib/analytics.js';

const MIN = 60e3;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const DAYS = 30;
const STORE_KEY = 'zigbee-hub.demo.v1';

const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const startOfDay = (ts) => {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const iso = (ts) => new Date(ts).toISOString();
const clone = (v) => JSON.parse(JSON.stringify(v));

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DEMO_DEVICES = [
  { device_id: 1, ieee_address: '0xa4c138f1e2d30001', friendly_name: 'Czujnik T/H – sala 101', model: 'NOUS E5', vendor: 'NOUS', location: 'Sala 101', device_type: 'env' },
  { device_id: 2, ieee_address: '0xa4c138f1e2d30002', friendly_name: 'Czujnik T/H – korytarz', model: 'NOUS E5', vendor: 'NOUS', location: 'Korytarz', device_type: 'env' },
  { device_id: 3, ieee_address: '0xa4c13852b7c40003', friendly_name: 'Żarówka RGB – recepcja', model: 'NOUS P3Z', vendor: 'NOUS', location: 'Recepcja', device_type: 'light' },
  { device_id: 4, ieee_address: '0xa4c1389f01aa0004', friendly_name: 'Listwa zasilająca – biuro 102', model: 'NOUS A11Z', vendor: 'NOUS', location: 'Biuro 102', device_type: 'strip' },
  { device_id: 5, ieee_address: '0x5c0272fffe4b0005', friendly_name: 'Pilot scen 4×3', model: 'Tuya TS0044', vendor: 'Tuya', location: 'Sala 101', device_type: 'remote' },
  { device_id: 6, ieee_address: '0x00124b002f8e0006', friendly_name: 'Przycisk – recepcja', model: 'SONOFF SNZB-01P', vendor: 'SONOFF', location: 'Recepcja', device_type: 'button' },
  { device_id: 7, ieee_address: '0x00124b0030ab0007', friendly_name: 'Czujnik obecności – sala 101', model: 'SONOFF SNZB-06P', vendor: 'SONOFF', location: 'Sala 101', device_type: 'occupancy' },
  { device_id: 8, ieee_address: '0xa4c138d4c5e60008', friendly_name: 'Czujnik wibracji z syreną', model: 'NOUS E14', vendor: 'NOUS', location: 'Serwerownia', device_type: 'vibration' },
  { device_id: 9, ieee_address: '0x404ccafffe120009', friendly_name: 'Czytnik RFID/PIN – drzwi główne', model: 'ESP32-C6 (moduł własny)', vendor: 'Zespół projektowy', location: 'Wejście główne', device_type: 'access' },
  { device_id: 10, ieee_address: '0x404ccafffe12000a', friendly_name: 'Ciepłomierz – obieg CO', model: 'ESP32-C6 + DS18B20 (moduł własny)', vendor: 'Zespół projektowy', location: 'Węzeł cieplny', device_type: 'heatmeter' },
  { device_id: 11, ieee_address: '0x404ccafffe12000b', friendly_name: 'Rygiel drzwi – wyjście binarne', model: 'ESP32-C6 (moduł własny)', vendor: 'Zespół projektowy', location: 'Wejście główne', device_type: 'switch' },
];

const SOCKET_LOADS = { state_l1: 61.8, state_l2: 41.5, state_l3: 24.6 };

function role(r) {
  const p = ROLES[r].preset;
  return { role: r, zones: [...p.zones], schedule: { ...p.schedule, days: [...p.schedule.days] } };
}

function seedUsers(now) {
  return [
    { user_id: 1, name: 'Anna Kowalska', email: 'a.kowalska@biuro.local', ...role('admin'), card_uid: '04:A3:2F:1B', has_pin: true, valid_until: null, active: true },
    { user_id: 2, name: 'Piotr Nowak', email: 'p.nowak@biuro.local', ...role('employee'), card_uid: '04:7C:91:E2', has_pin: true, valid_until: null, active: true },
    { user_id: 3, name: 'Katarzyna Wiśniewska', email: 'k.wisniewska@biuro.local', ...role('employee'), card_uid: '04:11:5D:A8', has_pin: false, valid_until: null, active: true },
    { user_id: 4, name: 'Marek Zieliński', email: 'm.zielinski@biuro.local', ...role('employee'), card_uid: null, has_pin: true, valid_until: null, active: true },
    { user_id: 5, name: 'Tomasz Lewandowski', email: 'serwis@techserv.local', ...role('service'), card_uid: '04:E9:03:7F', has_pin: true, valid_until: null, active: true },
    { user_id: 6, name: 'Julia Mazur', email: 'j.mazur@audyt.local', ...role('guest'), card_uid: '04:5B:C6:12', has_pin: false, valid_until: dayKey(now + 7 * DAY), active: true },
    { user_id: 7, name: 'Ewa Dąbrowska', email: 'e.dabrowska@biuro.local', ...role('employee'), card_uid: '04:2A:88:D0', has_pin: true, valid_until: null, active: false },
    { user_id: 8, name: 'Michał Wójcik', email: 'm.wojcik@biuro.local', ...role('employee'), card_uid: '04:C4:72:39', has_pin: true, valid_until: null, active: true },
  ];
}

// Parametry generowania historii wejść (typowa godzina przyjścia, frekwencja).
const ATTENDANCE = {
  1: { arrival: 7.55, p: 0.9 },
  2: { arrival: 8.1, p: 0.92 },
  3: { arrival: 8.45, p: 0.88 },
  4: { arrival: 7.85, p: 0.9 },
  5: { arrival: 9.4, p: 0.3 },
  6: { arrival: 9.55, p: 0.95, lastDays: 6 },
  7: { arrival: 8.0, p: 0.9, blockedLastDays: 5 },
  8: { arrival: 8.65, p: 0.85 },
};

const MESSAGES = {
  granted: 'Dostęp przyznany',
  denied: 'Odmowa dostępu',
  unknown_card: 'Nieznana karta',
  outside_hours: 'Poza godzinami dostępu',
  blocked: 'Konto zablokowane',
};

function loadPersisted() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
  } catch {
    return null;
  }
}

function persist() {
  if (!db) return;
  try {
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify({ users: db.users, signals: db.signals, nextUserId: db.nextUserId, automations: db.automations, nextAutomationId: db.nextAutomationId }),
    );
  } catch {
    // brak localStorage – zmiany tylko do odświeżenia strony
  }
}

export function resetDemo() {
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {
    // ignorujemy
  }
  db = null;
}

let db = null;
function store() {
  if (!db) db = build();
  return db;
}

function build() {
  const rand = mulberry32(20261025);
  const now = Date.now();
  const today0 = startOfDay(now);
  const start = today0 - (DAYS - 1) * DAY;
  const isWork = (ts) => {
    const wd = new Date(ts).getDay();
    return wd >= 1 && wd <= 5;
  };
  const hourOf = (ts) => {
    const d = new Date(ts);
    return d.getHours() + d.getMinutes() / 60;
  };

  // --- temperatura zewnętrzna (średnia dobowa) ---
  const outdoor = new Map();
  for (let i = 0; i < DAYS; i++) {
    const v = 10.5 - i * 0.14 + 3.1 * Math.sin(i / 3.3) + (rand() - 0.5) * 2.2;
    outdoor.set(dayKey(start + i * DAY), round(v, 1));
  }
  const outdoorAt = (ts) => (outdoor.get(dayKey(ts)) ?? 8) + 3.4 * Math.sin(((hourOf(ts) - 9) / 24) * 2 * Math.PI);

  // --- czujniki temperatury i wilgotności (co 10 min) ---
  const env = {};
  const windowOpen = today0 - 4 * DAY + 11 * HOUR; // anomalia: otwarte okno
  for (const [id, offset] of [
    [1, 0],
    [2, -1.2],
  ]) {
    const pts = [];
    for (let ts = start; ts <= now; ts += 10 * MIN) {
      const h = hourOf(ts);
      const work = isWork(ts);
      const occupied = work && h >= 8 && h < 17;
      const heating = h >= 6 && h < 20 ? (work ? 1 : 0.45) : 0;
      let temperature =
        20.3 + offset + 1.3 * heating + 0.5 * Math.sin(((h - 15) / 24) * 2 * Math.PI) + (occupied ? 0.45 : 0) + 0.07 * (outdoorAt(ts) - 8) + (rand() - 0.5) * 0.3;
      if (id === 1 && ts >= windowOpen && ts < windowOpen + 50 * MIN) temperature -= 3.4;
      let humidity = 47 - offset * 1.5 + 5 * Math.sin(((h - 4) / 24) * 2 * Math.PI) + (occupied ? 3.2 : 0) - (temperature - 21) * 1.4 + (rand() - 0.5) * 2;
      pts.push({ reading_id: pts.length + 1, device_id: id, temperature_c: round(temperature, 1), humidity_rh: round(clamp(humidity, 25, 80), 1), t: ts });
    }
    env[id] = pts;
  }

  // --- ciepłomierz (co 15 min) ---
  const heat = [];
  let energy = 1842.6;
  for (let ts = start; ts <= now; ts += 15 * MIN) {
    const h = hourOf(ts);
    const out = outdoorAt(ts);
    const comfort = isWork(ts) && h >= 6 && h < 19 ? 1 : 0.6;
    const power = round(Math.max(0.3, 0.44 * (20 - out)) * comfort * (0.92 + rand() * 0.16), 2);
    const dT = clamp(7 + 0.32 * (20 - out), 6, 16) * (0.95 + rand() * 0.1);
    const supply = clamp(42 + 1.15 * (20 - out), 40, 72) + (rand() - 0.5) * 0.8;
    energy += power * 0.25;
    heat.push({
      t: ts,
      supply_temp_c: round(supply, 1),
      return_temp_c: round(supply - dT, 1),
      flow_m3h: round(power / (1.163 * dT), 3),
      power_kw: power,
      energy_kwh: round(energy, 2),
    });
  }
  const heatDaily = [];
  for (let i = 0; i < DAYS; i++) {
    const day = dayKey(start + i * DAY);
    const items = heat.filter((r) => dayKey(r.t) === day);
    if (!items.length) continue;
    const avg = (k) => items.reduce((a, r) => a + r[k], 0) / items.length;
    heatDaily.push({
      day,
      energy_kwh: round(items.reduce((a, r) => a + r.power_kw * 0.25, 0), 2),
      avg_power_kw: round(avg('power_kw'), 2),
      avg_supply_c: round(avg('supply_temp_c'), 1),
      avg_return_c: round(avg('return_temp_c'), 1),
      outdoor_temp_c: outdoor.get(day),
    });
  }

  // --- listwa: pomiary co 15 min; dzienne zużycie energii liczone z tych samych pomiarów ---
  const power = [];
  let powerCounter = 41.6;
  for (let ts = start; ts <= now; ts += 15 * MIN) {
    const h = hourOf(ts);
    const working = isWork(ts) && h >= 7.6 && h < 17;
    const watts = working ? 190 + 110 * Math.sin(((h - 7.6) / 9.4) * Math.PI) + (rand() - 0.5) * 40 : 8 + rand() * 5;
    const voltage = 231 + 2.2 * Math.sin(ts / (3 * HOUR)) + (rand() - 0.5) * 1.2;
    powerCounter += (watts * 0.25) / 1000;
    power.push({ t: ts, power_w: round(watts, 1), voltage_v: round(voltage, 1), current_a: round(watts / voltage, 3), energy_kwh: round(powerCounter, 3) });
  }
  const powerDaily = [];
  for (let i = 0; i < DAYS; i++) {
    const day = dayKey(start + i * DAY);
    const kwh = power.filter((r) => dayKey(r.t) === day).reduce((a, r) => a + (r.power_w * 0.25) / 1000, 0);
    powerDaily.push({ day, device_id: 4, energy_kwh: round(kwh, 2) });
  }

  // --- zdarzenia z wejść binarnych i czujników ---
  const events = [];
  const pushEvent = (ts, device_id, type, action, value = null) => {
    if (ts <= now) events.push({ event_id: events.length + 1, device_id, type, action, value, t: ts });
  };
  for (let i = 0; i < DAYS; i++) {
    const day0 = start + i * DAY;
    if (isWork(day0)) {
      const arrive = day0 + (7.4 + rand() * 1.1) * HOUR;
      const lunchOut = day0 + (12 + rand() * 0.6) * HOUR;
      const lunchIn = lunchOut + (25 + rand() * 25) * MIN;
      const leave = day0 + (16 + rand() * 1.5) * HOUR;
      pushEvent(arrive, 7, 'occupancy', 'occupied', true);
      pushEvent(lunchOut, 7, 'occupancy', 'vacant', false);
      pushEvent(lunchIn, 7, 'occupancy', 'occupied', true);
      pushEvent(leave, 7, 'occupancy', 'vacant', false);
      const presses = Math.floor(rand() * 6);
      for (let k = 0; k < presses; k++) {
        const btn = 1 + Math.floor(rand() * 4);
        const r = rand();
        const kind = r < 0.62 ? 'single' : r < 0.86 ? 'double' : 'hold';
        pushEvent(day0 + (8 + rand() * 9) * HOUR, 5, 'button', `${btn}_${kind}`);
      }
      const clicks = Math.floor(rand() * 3);
      for (let k = 0; k < clicks; k++) {
        const r = rand();
        pushEvent(day0 + (8 + rand() * 8) * HOUR, 6, 'button', r < 0.7 ? 'single' : r < 0.9 ? 'double' : 'long');
      }
    } else if (rand() < 0.3) {
      const t0 = day0 + (10 + rand() * 3) * HOUR;
      pushEvent(t0, 7, 'occupancy', 'occupied', true);
      pushEvent(t0 + (40 + rand() * 60) * MIN, 7, 'occupancy', 'vacant', false);
    }
    if (rand() < 0.2) {
      const tv = day0 + rand() * 24 * HOUR;
      pushEvent(tv, 8, 'vibration', 'vibration', true);
      if (rand() < 0.4) pushEvent(tv + 5000, 8, 'alarm', 'siren_on', true);
    }
  }
  events.sort((a, b) => a.t - b.t);

  // --- użytkownicy i dziennik dostępu ---
  const persisted = loadPersisted();
  const users = persisted?.users ?? seedUsers(now);
  const signals = persisted?.signals ?? clone(DEFAULT_SIGNALS);
  const nextUserId = persisted?.nextUserId ?? 9;
  const automations = persisted?.automations ?? seedAutomations(now);
  const nextAutomationId = persisted?.nextAutomationId ?? automations.length + 1;
  const baseUsers = seedUsers(now);
  const logs = [];
  const pushLog = (ts, user, result, opts = {}) => {
    if (ts > now) return;
    const method = opts.method ?? (user?.card_uid ? (user.has_pin && rand() < 0.15 ? 'pin' : 'rfid') : 'pin');
    logs.push({
      log_id: logs.length + 1,
      t: ts,
      user_id: user?.user_id ?? null,
      user_name: user?.name ?? null,
      method,
      credential: method === 'rfid' ? (opts.uid ?? user?.card_uid) : '••••',
      point: opts.point ?? 'Drzwi główne',
      zone: opts.zone ?? 'main',
      result,
      message: opts.message ?? MESSAGES[result],
    });
  };
  for (let i = 0; i < DAYS; i++) {
    const day0 = start + i * DAY;
    const wd = new Date(day0).getDay();
    const daysAgo = DAYS - 1 - i;
    for (const u of baseUsers) {
      const a = ATTENDANCE[u.user_id];
      if (a.lastDays !== undefined && daysAgo >= a.lastDays) continue;
      if (!u.schedule.days.includes(wd)) {
        if (u.role === 'employee' && wd === 6 && rand() < 0.04) pushLog(day0 + (10 + rand() * 2) * HOUR, u, 'outside_hours');
        continue;
      }
      if (u.role === 'admin' && (wd === 0 || wd === 6) && rand() < 0.85) continue;
      if (rand() > a.p) continue;
      const arrival = day0 + (a.arrival + (rand() - 0.5) * 0.7) * HOUR;
      if (a.blockedLastDays !== undefined && daysAgo < a.blockedLastDays) {
        pushLog(arrival, u, 'blocked');
        continue;
      }
      if (u.has_pin && rand() < 0.05) pushLog(arrival - 40e3, u, 'denied', { method: 'pin', message: 'Błędny kod PIN' });
      pushLog(arrival, u, 'granted');
      if (rand() < 0.55) pushLog(day0 + (12.4 + rand() * 0.8) * HOUR, u, 'granted');
      if (u.role === 'service' || (u.role === 'admin' && rand() < 0.25)) {
        pushLog(arrival + (20 + rand() * 90) * MIN, u, 'granted', { point: 'Serwerownia', zone: 'server' });
      }
      if (u.role === 'employee' && rand() < 0.03) {
        pushLog(arrival + (60 + rand() * 120) * MIN, u, 'denied', { point: 'Serwerownia', zone: 'server', message: 'Brak uprawnień do strefy: Serwerownia' });
      }
      if (u.role === 'guest' && rand() < 0.15) pushLog(day0 + (16.3 + rand() * 0.8) * HOUR, u, 'outside_hours');
    }
    if (rand() < 0.14) {
      const uid = Array.from({ length: 4 }, () => Math.floor(rand() * 256).toString(16).padStart(2, '0').toUpperCase()).join(':');
      pushLog(day0 + (7 + rand() * 11) * HOUR, null, 'unknown_card', { method: 'rfid', uid });
    }
  }
  logs.sort((a, b) => a.t - b.t);

  // --- historia komend ---
  const commands = [
    { device_id: 3, command_type: 'light_scene', payload: { state: 'ON', brightness: 254, color_temp: 250 }, ago: 190 },
    { device_id: 4, command_type: 'socket_state', payload: { state_l2: 'OFF' }, ago: 140 },
    { device_id: 3, command_type: 'light_color', payload: { state: 'ON', color: { hex: '#3b82f6' } }, ago: 95 },
    { device_id: 11, command_type: 'switch_state', payload: { state: 'ON' }, ago: 48 },
    { device_id: 11, command_type: 'switch_state', payload: { state: 'OFF' }, ago: 47 },
    { device_id: 3, command_type: 'light_color_temp', payload: { state: 'ON', color_temp: 286 }, ago: 12 },
    // wykonania automatyzacji (command_type = automation:<id>, jak zapisuje backend)
    { device_id: 3, command_type: 'automation:8', payload: { state: 'ON', brightness: 254, color_temp: 250 }, ago: 760 },
    { device_id: 3, command_type: 'automation:5', payload: { state: 'ON', color: { hex: '#22c55e' }, effect: 'blink' }, ago: 180 },
    { device_id: 3, command_type: 'automation:1', payload: { state: 'TOGGLE' }, ago: 70 },
    { device_id: 3, command_type: 'automation:3', payload: { state: 'ON', brightness: 254 }, ago: 40 },
  ]
    .sort((a, b) => b.ago - a.ago)
    .map((c, i) => ({ command_id: i + 1, device_id: c.device_id, command_type: c.command_type, payload: c.payload, status: 'SENT', created_at: iso(now - c.ago * MIN) }));

  // --- ostatni znany stan urządzeń (jak cache ostatnich wiadomości MQTT) ---
  const lastOf = (arr) => arr[arr.length - 1];
  const lastEvent = (id) => [...events].reverse().find((e) => e.device_id === id);
  const lastHeat = lastOf(heat);
  const lastLog = lastOf(logs);
  const occ = lastEvent(7);
  const state = {
    1: { payload: { temperature: lastOf(env[1]).temperature_c, humidity: lastOf(env[1]).humidity_rh, battery: 87, voltage: 2900, linkquality: 142 }, last_seen: lastOf(env[1]).t },
    2: { payload: { temperature: lastOf(env[2]).temperature_c, humidity: lastOf(env[2]).humidity_rh, battery: 18, voltage: 2450, linkquality: 96 }, last_seen: lastOf(env[2]).t },
    3: { payload: { state: 'ON', brightness: 203, color_temp: 286, color_mode: 'color_temp', linkquality: 188 }, last_seen: now - 3 * MIN },
    4: { payload: { state_l1: 'ON', state_l2: 'OFF', state_l3: 'ON', power: 86.4, voltage: 231.6, current: 0.37, energy: 48.27, linkquality: 170 }, last_seen: now - 1 * MIN },
    // przyciski bateryjne zgłaszają się też okresowo (bateria, jakość łącza), nie tylko po naciśnięciu
    5: { payload: { action: lastEvent(5)?.action ?? null, battery: 92, linkquality: 120 }, last_seen: now - 52 * MIN },
    6: { payload: { action: lastEvent(6)?.action ?? null, battery: 100, linkquality: 134 }, last_seen: now - 38 * MIN },
    7: { payload: { occupancy: occ?.value ?? false, illumination: 'bright', linkquality: 160 }, last_seen: now - 4 * MIN },
    8: { payload: { vibration: false, alarm: 'OFF', battery: 76, linkquality: 101 }, last_seen: now - 25 * MIN },
    9: { payload: { last_result: lastLog?.result, last_user: lastLog?.user_name, linkquality: 155 }, last_seen: now - 2 * MIN },
    10: {
      payload: { supply_temp_c: lastHeat.supply_temp_c, return_temp_c: lastHeat.return_temp_c, flow_m3h: lastHeat.flow_m3h, power_kw: lastHeat.power_kw, energy_kwh: lastHeat.energy_kwh, battery: 78 },
      last_seen: lastHeat.t,
    },
    11: { payload: { state: 'OFF', linkquality: 149 }, last_seen: now - 47 * MIN },
  };

  const heatStatus = {
    device_id: 10,
    battery_pct: 78,
    battery_v: 3.86,
    report_interval_s: 900,
    sleep_mode: 'deep_sleep',
    zigbee_role: 'Sleepy End Device',
    last_report: iso(lastHeat.t),
    next_report: iso(lastHeat.t + 15 * MIN),
    avg_current_ua: 46,
    est_battery_days: 214,
    firmware: '1.2.0',
  };

  return { now, start, outdoor, env, heat, heatDaily, heatStatus, power, powerDaily, events, users, logs, signals, nextUserId, automations, nextAutomationId, commands, state };
}

// Przykładowe automatyzacje „Jeżeli → To” (urządzenia z DEMO_DEVICES).
function seedAutomations(now) {
  const ago = (min) => (min === null ? null : iso(now - min * MIN));
  const rule = (automation_id, name, trigger_type, trigger_config, action_config, lastMin, extra = {}) => ({
    automation_id,
    name,
    is_enabled: true,
    is_ai_generated: false,
    ai_confidence_score: null,
    trigger_type,
    trigger_config,
    action_config: { label: null, ...action_config },
    last_triggered_at: ago(lastMin),
    created_at: ago(9 * 24 * 60),
    ...extra,
  });
  return [
    rule(1, 'Pilot: przycisk 1 przełącza lampkę', 'BUTTON_ACTION', { device_id: 5, action: '1_single' }, { device_id: 3, payload: { state: 'TOGGLE' } }, 70),
    rule(2, 'Pilot: przycisk 2 – lampka na niebiesko', 'BUTTON_ACTION', { device_id: 5, action: '2_single' }, { device_id: 3, payload: { state: 'ON', color: { hex: '#3b82f6' } } }, 1500),
    rule(3, 'Ruch w sali 101 – zapal światło', 'SENSOR_THRESHOLD', { device_id: 7, metric: 'occupancy', operator: '=', value: true }, { device_id: 3, payload: { state: 'ON', brightness: 254 } }, 40),
    rule(4, 'Za zimno – lampka na pomarańczowo', 'SENSOR_THRESHOLD', { device_id: 1, metric: 'temperature', operator: '<', value: 19 }, { device_id: 3, payload: { state: 'ON', color: { hex: '#ff7a1a' } } }, null, { is_enabled: false }),
    rule(5, 'Wejście z kartą – zielone mignięcie', 'ACCESS_EVENT', { result: 'granted', device_id: 9 }, { device_id: 3, payload: { state: 'ON', color: { hex: '#22c55e' }, effect: 'blink' } }, 180),
    rule(6, 'Odmowa dostępu – czerwone mignięcie', 'ACCESS_EVENT', { result: 'refused', device_id: null }, { device_id: 3, payload: { state: 'ON', color: { hex: '#ef4444' }, effect: 'blink' } }, 2900),
    rule(7, 'Koniec dnia – wyłącz gniazda listwy', 'TIME_SCHEDULE', { time: '18:30', days: [1, 2, 3, 4, 5] }, { device_id: 4, payload: { state_l1: 'OFF', state_l2: 'OFF', state_l3: 'OFF' } }, 1520),
    rule(8, 'Poranne światło (wyuczone z obecności)', 'TIME_SCHEDULE', { time: '07:15', days: [1, 2, 3, 4, 5] }, { device_id: 3, payload: { state: 'ON', brightness: 254, color_temp: 250 } }, 760, {
      is_ai_generated: true,
      ai_confidence_score: 0.86,
    }),
  ];
}

// ---- agregaty dla zakładki Analiza danych (ten sam kształt, co GET /api/analytics/…) ----

// Surowe punkty pogrupowane wg urządzenia; wielkości nazwane jak w backendzie (wartości przed skalowaniem).
function rawSeries(source) {
  const s = store();
  if (source === 'env') {
    return Object.entries(s.env).map(([id, pts]) => [Number(id), pts.map((p) => ({ t: p.t, temperature: p.temperature_c, humidity: p.humidity_rh }))]);
  }
  if (source === 'power') {
    return [[4, s.power.map((p) => ({ t: p.t, power: p.power_w, voltage: p.voltage_v, current: p.current_a, energy: p.energy_kwh }))]];
  }
  if (source === 'heat') {
    const span = s.heat.length > 1 ? s.heat[s.heat.length - 1].t - s.heat[0].t : 1;
    return [
      [
        10,
        s.heat.map((p) => ({
          t: p.t,
          supply: p.supply_temp_c,
          return: p.return_temp_c,
          delta: round(p.supply_temp_c - p.return_temp_c, 2),
          flow: round((p.flow_m3h * 1000) / 60, 3),
          power: round(p.power_kw * 1000, 1),
          energy: p.energy_kwh,
          battery: Math.round(90 - (12 * (p.t - s.heat[0].t)) / span),
        })),
      ],
    ];
  }
  return [];
}

const metricKeys = (source) => Object.keys(SERIES_SOURCES[source]?.metrics ?? {});

function demoSeries(source, { from, to } = {}, { deviceIds = [], bucket = 'auto' } = {}) {
  const end = to ?? Date.now();
  const begin = from ?? end - 7 * DAY;
  const bucketS = pickBucket(bucket, end - begin);
  const keys = metricKeys(source);
  const rows = [];
  for (const [deviceId, pts] of rawSeries(source)) {
    if (deviceIds.length && !deviceIds.map(Number).includes(deviceId)) continue;
    const groups = new Map();
    for (const p of pts) {
      if (!inRange(p.t, begin, end)) continue;
      const key = bucketS >= 86400 ? startOfDay(p.t) : Math.floor(p.t / (bucketS * 1000)) * bucketS * 1000;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    }
    for (const [t, items] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
      const row = { t, device_id: deviceId, n: items.length }; // t w ms, jak w odpowiedzi backendu
      for (const k of keys) {
        const vals = items.map((i) => i[k]).filter((v) => typeof v === 'number');
        row[k] = vals.length ? { avg: round(vals.reduce((a, b) => a + b, 0) / vals.length, 3), min: Math.min(...vals), max: Math.max(...vals) } : null;
      }
      rows.push(row);
    }
  }
  rows.sort((a, b) => a.t - b.t || a.device_id - b.device_id);
  return { source, bucket_s: bucketS, rows };
}

function demoProfile(source, { from, to } = {}, { deviceIds = [] } = {}) {
  const keys = metricKeys(source).filter((k) => !SERIES_SOURCES[source].metrics[k].counter);
  const rows = [];
  for (const [deviceId, pts] of rawSeries(source)) {
    if (deviceIds.length && !deviceIds.map(Number).includes(deviceId)) continue;
    const cells = new Map();
    for (const p of pts) {
      if (!inRange(p.t, from, to)) continue;
      const d = new Date(p.t);
      const key = ((d.getDay() + 6) % 7) * 24 + d.getHours();
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(p);
    }
    for (const [key, items] of [...cells.entries()].sort((a, b) => a[0] - b[0])) {
      const row = { device_id: deviceId, dow: Math.floor(key / 24), hour: key % 24, n: items.length };
      for (const k of keys) {
        const vals = items.map((i) => i[k]).filter((v) => typeof v === 'number');
        row[k] = vals.length ? round(vals.reduce((a, b) => a + b, 0) / vals.length, 3) : null;
      }
      rows.push(row);
    }
  }
  return { source, rows };
}

// ===================== API demo (kształt jak w kontrakcie) =====================

const inRange = (t, from, to) => (!from || t >= from) && (!to || t <= to);

export const demo = {
  devices: () => clone(DEMO_DEVICES),

  readings(deviceId, { from, to } = {}) {
    const pts = store().env[deviceId] ?? [];
    return pts.filter((p) => inRange(p.t, from, to)).map(({ t, ...rest }) => ({ ...rest, recorded_at: iso(t) }));
  },

  state() {
    const s = store();
    return Object.entries(s.state).map(([id, v]) => {
      const dev = DEMO_DEVICES.find((d) => d.device_id === Number(id));
      return { device_id: Number(id), ieee_address: dev?.ieee_address, last_seen: iso(v.last_seen), payload: clone(v.payload) };
    });
  },

  commands({ limit = 50 } = {}) {
    return clone(store().commands).reverse().slice(0, limit);
  },

  command({ device_id, command_type, payload }) {
    const s = store();
    const id = s.commands.length + 1;
    s.commands.push({ command_id: id, device_id, command_type, payload: clone(payload), status: 'SENT', created_at: iso(Date.now()) });
    const entry = s.state[device_id];
    if (entry) {
      const next = { ...entry.payload };
      for (const [k, v] of Object.entries(payload)) {
        if (k === 'transition' || k === 'effect') continue;
        if (v === 'TOGGLE') next[k] = next[k] === 'ON' ? 'OFF' : 'ON';
        else next[k] = v;
      }
      if ('color' in payload) next.color_mode = 'xy';
      if ('color_temp' in payload) {
        next.color_mode = 'color_temp';
        delete next.color;
      }
      if ('color' in payload) delete next.color_temp;
      if (Object.keys(SOCKET_LOADS).some((k) => k in payload)) {
        const power = Object.entries(SOCKET_LOADS).reduce((a, [k, w]) => a + (next[k] === 'ON' ? w * (0.95 + Math.random() * 0.1) : 0), 0);
        next.power = round(power, 1);
        next.current = round(power / (next.voltage || 230), 2);
      }
      entry.payload = next;
      entry.last_seen = Date.now();
    }
    return { success: true, command_id: id, message: 'Komenda zapisana (tryb demo – nie wysłano do urządzenia)' };
  },

  events({ from, to, type, device_id } = {}) {
    return store()
      .events.filter((e) => inRange(e.t, from, to) && (!type || e.type === type) && (!device_id || e.device_id === Number(device_id)))
      .map(({ t, ...rest }) => ({ ...rest, recorded_at: iso(t) }));
  },

  users: () => clone(store().users),

  createUser(body) {
    const s = store();
    const { pin, ...rest } = body;
    const user = { ...rest, user_id: s.nextUserId++, has_pin: Boolean(pin), created_at: iso(Date.now()) };
    s.users.push(user);
    persist();
    return clone(user);
  },

  updateUser(id, body) {
    const s = store();
    const idx = s.users.findIndex((u) => u.user_id === Number(id));
    if (idx < 0) throw new Error('Nie znaleziono użytkownika');
    const { pin, ...rest } = body;
    s.users[idx] = { ...s.users[idx], ...rest, has_pin: pin ? true : rest.has_pin ?? s.users[idx].has_pin };
    persist();
    return clone(s.users[idx]);
  },

  deleteUser(id) {
    const s = store();
    s.users = s.users.filter((u) => u.user_id !== Number(id));
    persist();
    return null;
  },

  accessLogs({ from, to, user_id, result } = {}) {
    return store()
      .logs.filter((l) => inRange(l.t, from, to) && (!user_id || l.user_id === Number(user_id)) && (!result || l.result === result))
      .map(({ t, ...rest }) => ({ ...rest, recorded_at: iso(t) }));
  },

  signals: () => clone(store().signals),

  saveSignals(body) {
    store().signals = clone(body);
    persist();
    return clone(body);
  },

  heatReadings({ from, to } = {}) {
    return store()
      .heat.filter((r) => inRange(r.t, from, to))
      .map(({ t, ...rest }) => ({ ...rest, recorded_at: iso(t) }));
  },

  heatDaily({ from, to } = {}) {
    return clone(store().heatDaily.filter((d) => inRange(parseDayKey(d.day), from ? startOfDay(from) : null, to)));
  },

  heatStatus: () => clone(store().heatStatus),

  powerDaily({ from, to } = {}) {
    return clone(store().powerDaily.filter((d) => inRange(parseDayKey(d.day), from ? startOfDay(from) : null, to)));
  },

  outdoorDaily() {
    return new Map(store().outdoor);
  },

  analyticsSeries: (source, range, options) => demoSeries(source, range, options),
  analyticsProfile: (source, range, options) => demoProfile(source, range, options),

  health: () => ({ api: 'ok', mqtt: 'connected', db: 'ok', uptime_s: 86400 * 3 + 5230, demo: true }),

  automations: () => clone(store().automations),

  createAutomation(body) {
    const s = store();
    const rule = { is_ai_generated: false, ai_confidence_score: null, last_triggered_at: null, ...clone(body), automation_id: s.nextAutomationId++, created_at: iso(Date.now()) };
    s.automations.push(rule);
    persist();
    return clone(rule);
  },

  updateAutomation(id, body) {
    const s = store();
    const idx = s.automations.findIndex((r) => r.automation_id === Number(id));
    if (idx < 0) throw new Error('Nie znaleziono automatyzacji');
    const { automation_id, created_at, last_triggered_at, is_ai_generated, ai_confidence_score, ...rest } = clone(body);
    s.automations[idx] = { ...s.automations[idx], ...rest };
    persist();
    return clone(s.automations[idx]);
  },

  deleteAutomation(id) {
    const s = store();
    s.automations = s.automations.filter((r) => r.automation_id !== Number(id));
    persist();
    return null;
  },

  // „Uruchom teraz” w trybie demo: zmienia stan urządzenia docelowego jak zwykła komenda.
  runAutomation(id) {
    const s = store();
    const rule = s.automations.find((r) => r.automation_id === Number(id));
    if (!rule) throw new Error('Nie znaleziono automatyzacji');
    const result = demo.command({ device_id: rule.action_config.device_id, command_type: `automation:${rule.automation_id}`, payload: rule.action_config.payload });
    rule.last_triggered_at = iso(Date.now());
    persist();
    return { ...result, message: 'Akcja wykonana w danych demo (nie wysłano do urządzenia)' };
  },
};
