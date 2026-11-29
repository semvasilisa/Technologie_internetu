// Automatyzacje „Jeżeli → To”: słowniki warunków i akcji, opisy reguł po polsku, budowa komend.
// Reguły zapisuje i wykonuje backend (tabela automations, plik lib/automations.js w backendzie):
//   trigger_type + trigger_config  →  action_config = { device_id, payload (Zigbee2MQTT), label }.
import { Clock3, Gamepad2, KeyRound, Thermometer } from 'lucide-react';
import { WEEKDAYS } from './access.js';
import { eventText } from './events.js';
import { fmtNum } from './format.js';
import {
  brightnessToPct,
  KELVIN_MAX,
  KELVIN_MIN,
  kelvinToMired,
  LIGHT_EFFECTS,
  LIGHT_SCENES,
  lightPreviewColor,
  miredToKelvin,
  pctToBrightness,
} from './zigbee.js';

// ========================= Warunki („Jeżeli”) =========================

export const TRIGGERS = {
  BUTTON_ACTION: { label: 'Przycisk / pilot', description: 'Naciśnięcie przycisku na pilocie lub przycisku ZigBee', icon: Gamepad2, tone: 'violet' },
  SENSOR_THRESHOLD: { label: 'Odczyt czujnika', description: 'Przekroczenie progu albo zmiana stanu, np. wykryty ruch', icon: Thermometer, tone: 'warning' },
  TIME_SCHEDULE: { label: 'Harmonogram', description: 'O wybranej godzinie w wybrane dni tygodnia', icon: Clock3, tone: 'info' },
  ACCESS_EVENT: { label: 'Kontrola dostępu', description: 'Przyłożenie karty lub wpisanie PIN-u na czytniku', icon: KeyRound, tone: 'accent' },
};

// Typy urządzeń, które mogą być źródłem warunku.
export const TRIGGER_DEVICE_TYPES = {
  BUTTON_ACTION: ['remote', 'button'],
  SENSOR_THRESHOLD: ['env', 'occupancy', 'vibration', 'strip', 'heatmeter'],
  ACCESS_EVENT: ['access'],
};

// Pilot TS0044: 4 przyciski × 3 gesty (1_single … 4_hold); przycisk SNZB-01P: single / double / long.
export const REMOTE_GESTURES = [
  { id: 'single', label: 'pojedyncze' },
  { id: 'double', label: 'podwójne' },
  { id: 'hold', label: 'przytrzymanie' },
];

export function buttonActions(type) {
  if (type === 'remote') return [1, 2, 3, 4].flatMap((n) => REMOTE_GESTURES.map((g) => ({ value: `${n}_${g.id}`, label: eventText({ action: `${n}_${g.id}` }) })));
  if (type === 'button') return ['single', 'double', 'long'].map((a) => ({ value: a, label: eventText({ action: a }) }));
  return [];
}

export const OPERATORS = [
  { value: '<', label: '< mniejsza niż' },
  { value: '>', label: '> większa niż' },
  { value: '=', label: '= równa' },
  { value: '!=', label: '≠ różna od' },
];
const OP_SYMBOL = { '<': '<', '>': '>', '=': '=', '!=': '≠' };

// Wynik próby dostępu (backend: granted / refused = każda odmowa / any).
export const ACCESS_RESULTS = {
  granted: { label: 'Dostęp przyznany', tone: 'success' },
  refused: { label: 'Odmowa dostępu', tone: 'danger', hint: 'błędny PIN, nieznana karta, poza godzinami, blokada' },
  any: { label: 'Każda próba dostępu', tone: 'neutral' },
};

// Wielkości z raportów czujników (nazwy pól jak w Zigbee2MQTT) + domyślny próg w formularzu.
export const METRICS = {
  temperature: { label: 'Temperatura', unit: '°C', step: 0.5, op: '<', def: 19 },
  humidity: { label: 'Wilgotność', unit: '%', step: 1, op: '>', def: 65 },
  occupancy: { label: 'Obecność', boolean: true, yes: 'wykryto obecność', no: 'brak obecności' },
  vibration: { label: 'Wibracje', boolean: true, yes: 'wykryto wibracje', no: 'brak wibracji' },
  power: { label: 'Moc', unit: 'W', step: 10, op: '>', def: 100 },
  current: { label: 'Prąd', unit: 'A', step: 0.1, op: '>', def: 1 },
  voltage: { label: 'Napięcie', unit: 'V', step: 1, op: '<', def: 210 },
  energy: { label: 'Energia', unit: 'kWh', step: 0.1, op: '>', def: 50 },
  battery: { label: 'Bateria', unit: '%', step: 5, op: '<', def: 20 },
  supply_temp_c: { label: 'Temperatura zasilania', unit: '°C', step: 1, op: '<', def: 40 },
  return_temp_c: { label: 'Temperatura powrotu', unit: '°C', step: 1, op: '<', def: 30 },
  flow_m3h: { label: 'Przepływ', unit: 'm³/h', step: 0.1, op: '<', def: 0.1 },
  power_kw: { label: 'Moc cieplna', unit: 'kW', step: 0.5, op: '>', def: 5 },
};

const TYPE_METRICS = {
  env: ['temperature', 'humidity', 'battery'],
  occupancy: ['occupancy'],
  vibration: ['vibration', 'battery'],
  strip: ['power', 'current', 'voltage', 'energy'],
  heatmeter: ['supply_temp_c', 'return_temp_c', 'flow_m3h', 'power_kw'],
};
// Pola raportu, które nie są pomiarami (voltage w czujnikach bateryjnych to napięcie baterii w mV).
const NOT_METRICS = new Set(['linkquality', 'voltage', 'brightness', 'color_temp', 'transition', 'last_seen']);
export const METRIC_RE = /^[a-z][a-z0-9_]{0,31}$/;

export const metricMeta = (key, sample) => METRICS[key] ?? { label: key, unit: '', step: 1, op: '>', def: 0, boolean: typeof sample === 'boolean' };

// Wielkości do wyboru: znane dla typu urządzenia + inne liczby / flagi z ostatniego raportu.
export function metricOptions(type, state) {
  const keys = [...(TYPE_METRICS[type] ?? [])];
  for (const [k, v] of Object.entries(state ?? {})) {
    if (keys.includes(k) || NOT_METRICS.has(k) || !METRIC_RE.test(k)) continue;
    if (typeof v === 'boolean' || typeof v === 'number') keys.push(k);
  }
  return keys.map((k) => ({ value: k, ...metricMeta(k, state?.[k]) }));
}

const decimals = (v) => Math.min(2, (String(v).split('.')[1] ?? '').length);
export const fmtMetric = (value, meta) => `${fmtNum(value, decimals(value))}${meta.unit ? (meta.unit === '%' ? '%' : ` ${meta.unit}`) : ''}`;

export const DAY_PRESETS = [
  { label: 'Codziennie', days: [1, 2, 3, 4, 5, 6, 0] },
  { label: 'Dni robocze', days: [1, 2, 3, 4, 5] },
  { label: 'Weekend', days: [6, 0] },
];

export function daysLabel(days = []) {
  const set = new Set(days.map(Number));
  if (set.size === 7) return 'codziennie';
  if (set.size === 5 && [1, 2, 3, 4, 5].every((d) => set.has(d))) return 'w dni robocze';
  if (set.size === 2 && set.has(0) && set.has(6)) return 'w weekendy';
  return WEEKDAYS.filter((d) => set.has(d.id))
    .map((d) => d.short)
    .join(', ');
}

// ========================= Akcje („To”) =========================

export const ACTION_KINDS = {
  toggle: 'Przełącz',
  on: 'Włącz',
  off: 'Wyłącz',
  color: 'Kolor',
  brightness: 'Jasność',
  color_temp: 'Barwa bieli',
  scene: 'Scena',
  effect: 'Efekt',
  siren_on: 'Włącz syrenę',
  siren_off: 'Wyłącz syrenę',
  custom: 'Własna komenda (JSON)',
};

const TYPE_ACTIONS = {
  light: ['toggle', 'on', 'off', 'color', 'brightness', 'color_temp', 'scene', 'effect', 'custom'],
  strip: ['toggle', 'on', 'off', 'custom'],
  switch: ['toggle', 'on', 'off', 'custom'],
  vibration: ['siren_on', 'siren_off', 'custom'],
};
export const actionKindsFor = (type) => TYPE_ACTIONS[type] ?? ['custom'];

// Urządzenia, które mogą wykonać akcję (bez czujników i wejść). Inne typy – tylko własna komenda.
export const ACTION_DEVICE_TYPES = ['light', 'strip', 'switch', 'vibration', 'access', 'other'];

export const COLOR_EFFECTS = [
  { value: '', label: 'Bez efektu' },
  { value: 'blink', label: 'Z mignięciem' },
  { value: 'breathe', label: 'Z oddychaniem' },
];

export const defaultActionParams = () => ({
  kind: 'toggle',
  socket: 'all',
  color: '#ff3b30',
  colorEffect: '',
  brightness: 70,
  kelvin: 4000,
  scene: LIGHT_SCENES[0].id,
  effect: 'blink',
  custom: '{\n  "state": "ON"\n}',
});

const SWITCH = { on: 'ON', off: 'OFF', toggle: 'TOGGLE' };

// Parametry formularza → payload Zigbee2MQTT. Zwraca { payload } albo { error }.
export function buildPayload(type, p) {
  const sw = SWITCH[p.kind];
  if (sw) {
    if (type !== 'strip') return { payload: { state: sw } };
    if (p.socket === 'all') return { payload: { state_l1: sw, state_l2: sw, state_l3: sw } };
    return { payload: { [`state_l${p.socket}`]: sw } };
  }
  switch (p.kind) {
    case 'color':
      if (!/^#[0-9a-f]{6}$/i.test(p.color ?? '')) return { error: 'Kolor w formacie #RRGGBB.' };
      return { payload: { state: 'ON', color: { hex: p.color }, ...(p.colorEffect ? { effect: p.colorEffect } : {}) } };
    case 'brightness':
      return { payload: { state: 'ON', brightness: pctToBrightness(p.brightness) } };
    case 'color_temp':
      return { payload: { state: 'ON', color_temp: kelvinToMired(p.kelvin) } };
    case 'scene':
      return { payload: JSON.parse(JSON.stringify((LIGHT_SCENES.find((s) => s.id === p.scene) ?? LIGHT_SCENES[0]).payload)) };
    case 'effect':
      return { payload: { effect: p.effect } };
    case 'siren_on':
      return { payload: { alarm: 'ON' } };
    case 'siren_off':
      return { payload: { alarm: 'OFF' } };
    default: {
      let payload;
      try {
        payload = JSON.parse(p.custom);
      } catch (err) {
        return { error: `Niepoprawny JSON: ${err.message}` };
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !Object.keys(payload).length) {
        return { error: 'Komenda musi być niepustym obiektem JSON, np. {"state": "ON"}.' };
      }
      return { payload };
    }
  }
}

function sortKeys(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
  return Object.fromEntries(
    Object.keys(v)
      .sort()
      .map((k) => [k, sortKeys(v[k])]),
  );
}
const sameJson = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
export const findScene = (payload) => LIGHT_SCENES.find((s) => sameJson(s.payload, payload));

// Payload zapisanej reguły → parametry formularza. Rodzaj akcji przyjmujemy tylko wtedy, gdy
// formularz odtworzy dokładnie ten sam payload – inaczej „własna komenda” (nic nie ginie przy edycji).
export function paramsFromPayload(type, payload) {
  const base = defaultActionParams();
  if (!payload || typeof payload !== 'object' || !Object.keys(payload).length) return base;
  const candidates = [
    ...['toggle', 'on', 'off'].flatMap((kind) => ['all', '1', '2', '3'].map((socket) => ({ kind, socket }))),
    { kind: 'color', color: payload.color?.hex, colorEffect: payload.effect ?? '' },
    { kind: 'brightness', brightness: brightnessToPct(payload.brightness) },
    { kind: 'color_temp', kelvin: payload.color_temp ? miredToKelvin(payload.color_temp) : base.kelvin },
    ...LIGHT_SCENES.map((s) => ({ kind: 'scene', scene: s.id })),
    { kind: 'effect', effect: payload.effect },
    { kind: 'siren_on' },
    { kind: 'siren_off' },
  ];
  const kinds = actionKindsFor(type);
  for (const c of candidates) {
    if (!kinds.includes(c.kind)) continue;
    if (c.kind === 'color' && !['', 'blink', 'breathe'].includes(c.colorEffect)) continue;
    const params = { ...base, ...c };
    const built = buildPayload(type, params);
    if (built.payload && sameJson(built.payload, payload)) return params;
  }
  return { ...base, kind: 'custom', custom: JSON.stringify(payload, null, 2) };
}

export const clampKelvin = (k) => Math.min(KELVIN_MAX, Math.max(KELVIN_MIN, k));

// ========================= Opisy reguł =========================

const lower = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const capital = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const SWITCH_WORDS = { ON: 'włącz', OFF: 'wyłącz', TOGGLE: 'przełącz' };
const SHORT = { ON: 'wł.', OFF: 'wył.', TOGGLE: 'przełącz' };

// „Jeżeli …” → { subject: nazwa urządzenia | null, text }
export function describeTrigger(rule, nameOf = () => null) {
  const t = rule.trigger_config ?? {};
  const device = (id) => (id ? nameOf(id) ?? `urządzenie #${id}` : 'nie wybrano urządzenia');
  switch (rule.trigger_type) {
    case 'BUTTON_ACTION':
      return { subject: device(t.device_id), text: lower(eventText({ action: t.action })) };
    case 'SENSOR_THRESHOLD': {
      const meta = metricMeta(t.metric, t.value);
      if (typeof t.value === 'boolean') {
        const positive = (t.operator === '!=') !== t.value;
        return { subject: device(t.device_id), text: meta.yes ? (positive ? meta.yes : meta.no) : `${t.metric} = ${positive ? 'tak' : 'nie'}` };
      }
      return { subject: device(t.device_id), text: `${lower(meta.label)} ${OP_SYMBOL[t.operator] ?? t.operator} ${fmtMetric(t.value, meta)}` };
    }
    case 'TIME_SCHEDULE':
      return { subject: null, text: `${daysLabel(t.days)} o ${t.time}` };
    case 'ACCESS_EVENT':
      return { subject: t.device_id ? device(t.device_id) : 'dowolny czytnik', text: lower(ACCESS_RESULTS[t.result]?.label ?? String(t.result)) };
    default:
      return { subject: null, text: String(rule.trigger_type ?? 'nieznany warunek') };
  }
}

// Payload → lista czynności po polsku, np. ['kolor #22c55e', 'efekt „mignięcie”'].
export function describePayload(payload) {
  if (!payload || typeof payload !== 'object') return [];
  const scene = findScene(payload);
  if (scene) return [`scena „${scene.label}”`];
  const p = { ...payload };
  const parts = [];
  const sockets = Object.keys(p)
    .filter((k) => /^state_l\d+$/.test(k))
    .sort();
  if (sockets.length) {
    const values = [...new Set(sockets.map((k) => String(p[k]).toUpperCase()))];
    if (sockets.length >= 3 && values.length === 1) parts.push(`wszystkie gniazda: ${SHORT[values[0]] ?? values[0]}`);
    else sockets.forEach((k) => parts.push(`gniazdo ${k.slice(7)}: ${SHORT[String(p[k]).toUpperCase()] ?? p[k]}`));
    sockets.forEach((k) => delete p[k]);
  }
  if ('state' in p) {
    const s = String(p.state).toUpperCase();
    const lightAttrs = ['brightness', 'color', 'color_temp'].some((k) => k in p);
    if (!(s === 'ON' && lightAttrs)) parts.push(SWITCH_WORDS[s] ?? `state: ${p.state}`);
    delete p.state;
  }
  if ('color' in p) {
    parts.push(p.color?.hex ? `kolor ${p.color.hex}` : 'kolor');
    delete p.color;
  }
  if ('color_temp' in p) {
    parts.push(`barwa ${miredToKelvin(p.color_temp)} K`);
    delete p.color_temp;
  }
  if ('brightness' in p) {
    parts.push(`jasność ${brightnessToPct(p.brightness)}%`);
    delete p.brightness;
  }
  if ('effect' in p) {
    const effect = LIGHT_EFFECTS.find((e) => e.id === p.effect);
    parts.push(`efekt „${effect ? lower(effect.label) : p.effect}”`);
    delete p.effect;
  }
  if ('alarm' in p) {
    const a = String(p.alarm).toUpperCase();
    parts.push(a === 'ON' ? 'włącz syrenę' : a === 'OFF' ? 'wyłącz syrenę' : `alarm: ${p.alarm}`);
    delete p.alarm;
  }
  if ('transition' in p) {
    parts.push(`przejście ${fmtNum(p.transition, decimals(p.transition))} s`);
    delete p.transition;
  }
  for (const [k, val] of Object.entries(p)) parts.push(`${k}: ${typeof val === 'object' ? JSON.stringify(val) : val}`);
  return parts;
}

const hasColor = (payload) => Boolean(payload && (payload.color || payload.color_temp));

// „To …” → { subject: nazwa urządzenia, text, color (podgląd koloru lampki) }
export function describeAction(rule, nameOf = () => null) {
  const a = rule.action_config ?? {};
  const parts = describePayload(a.payload);
  const scene = a.payload ? findScene(a.payload) : null;
  return {
    subject: a.device_id ? nameOf(a.device_id) ?? `urządzenie #${a.device_id}` : 'nie wybrano urządzenia',
    text: parts.length ? parts.join(', ') : a.label ?? 'komenda',
    color: scene ? scene.swatch : hasColor(a.payload) ? lightPreviewColor(a.payload) : null,
  };
}

// Nazwa proponowana, gdy użytkownik nie wpisze własnej.
export function autoName(rule, nameOf) {
  const t = describeTrigger(rule, nameOf);
  const a = describeAction(rule, nameOf);
  const name = `${capital(t.subject ? `${t.subject}: ${t.text}` : t.text)} → ${a.subject}: ${a.text}`;
  return name.length > 100 ? `${name.slice(0, 99)}…` : name;
}

// Treść reguły do zapisu (PUT wymaga kompletu pól).
export const ruleBody = (r) => ({
  name: r.name,
  is_enabled: r.is_enabled,
  trigger_type: r.trigger_type,
  trigger_config: r.trigger_config,
  action_config: r.action_config,
});

// Wykonanie zapisane przez backend w command_queue: command_type = automation:<id>.
export const automationIdOf = (command) => {
  const m = /^automation:(\d+)$/.exec(command?.command_type ?? '');
  return m ? Number(m[1]) : null;
};
