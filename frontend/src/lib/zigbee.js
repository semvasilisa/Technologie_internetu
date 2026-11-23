// Budowanie payloadów zgodnych z Zigbee2MQTT (temat: zigbee2mqtt/<ieee_address>/set).
// Backend przekazuje payload bez zmian, więc nazwy pól muszą odpowiadać „exposes” urządzenia.

export const BRIGHTNESS_MAX = 254;
export const KELVIN_MIN = 2700; // zakres żarówki NOUS P3Z
export const KELVIN_MAX = 6500;

export const kelvinToMired = (k) => Math.round(1e6 / k);
export const miredToKelvin = (m) => Math.round(1e6 / m);
export const pctToBrightness = (pct) => Math.max(1, Math.round((pct / 100) * BRIGHTNESS_MAX));
export const brightnessToPct = (b) => Math.round(((b ?? 0) / BRIGHTNESS_MAX) * 100);

const withTransition = (payload, transition) =>
  transition > 0 ? { ...payload, transition } : payload;

export const light = {
  state: (on) => ({ state: on ? 'ON' : 'OFF' }),
  toggle: () => ({ state: 'TOGGLE' }),
  brightness: (pct, transition = 0) => withTransition({ state: 'ON', brightness: pctToBrightness(pct) }, transition),
  color: (hex, transition = 0) => withTransition({ state: 'ON', color: { hex } }, transition),
  colorTemp: (kelvin, transition = 0) => withTransition({ state: 'ON', color_temp: kelvinToMired(kelvin) }, transition),
  effect: (effect) => ({ effect }),
};

// Efekty wbudowane w Zigbee2MQTT (cluster Identify / Tuya).
export const LIGHT_EFFECTS = [
  { id: 'blink', label: 'Mignięcie', description: 'Pojedyncze mignięcie' },
  { id: 'breathe', label: 'Oddychanie', description: 'Płynne rozjaśnianie i ściemnianie' },
  { id: 'okay', label: 'Potwierdzenie', description: 'Krótka sekwencja „OK”' },
  { id: 'channel_change', label: 'Zmiana kanału', description: 'Sygnalizacja zmiany' },
  { id: 'finish_effect', label: 'Zakończ efekt', description: 'Kończy po bieżącym cyklu' },
  { id: 'stop_effect', label: 'Zatrzymaj efekt', description: 'Natychmiast przerywa' },
];

export const COLOR_PRESETS = [
  '#ff3b30', '#ff7a1a', '#ffb800', '#ffe14d', '#8be04e', '#22c55e',
  '#14b8a6', '#06b6d4', '#3b82f6', '#4f46e5', '#8b5cf6', '#d946ef',
  '#ec4899', '#ffd8a8', '#fff4e0', '#ffffff',
];

// Sceny = gotowe zestawy parametrów wysyłane jedną komendą.
export const LIGHT_SCENES = [
  { id: 'work', label: 'Praca', description: '4000 K · 100%', swatch: '#fff1dc', payload: { state: 'ON', brightness: 254, color_temp: kelvinToMired(4000) } },
  { id: 'focus', label: 'Skupienie', description: '6500 K · 90%', swatch: '#e9f0ff', payload: { state: 'ON', brightness: 229, color_temp: kelvinToMired(6500) } },
  { id: 'relax', label: 'Relaks', description: '2700 K · 40%', swatch: '#ffc98a', payload: { state: 'ON', brightness: 102, color_temp: kelvinToMired(2700) } },
  { id: 'presentation', label: 'Prezentacja', description: 'Niebieski · 30%', swatch: '#3b82f6', payload: { state: 'ON', brightness: 76, color: { hex: '#3b82f6' } } },
  { id: 'alarm', label: 'Alarm', description: 'Czerwony · mignięcie', swatch: '#ff3b30', payload: { state: 'ON', brightness: 254, color: { hex: '#ff3b30' }, effect: 'blink' } },
  { id: 'night', label: 'Noc', description: 'Bursztyn · 8%', swatch: '#ff9f43', payload: { state: 'ON', brightness: 20, color: { hex: '#ff9f43' } } },
];

// Sekwencje kolorów odtwarzane przez panel (kolejne komendy z płynnym przejściem).
export const COLOR_CYCLES = [
  { id: 'rainbow', label: 'Tęcza', colors: ['#ff3b30', '#ffb800', '#22c55e', '#06b6d4', '#4f46e5', '#d946ef'] },
  { id: 'ocean', label: 'Ocean', colors: ['#0ea5e9', '#14b8a6', '#3b82f6', '#06b6d4'] },
  { id: 'sunset', label: 'Zachód słońca', colors: ['#ff7a1a', '#ff3b30', '#ec4899', '#ffb800'] },
];

// Listwa NOUS A11Z (TS011F) – trzy niezależne gniazda.
export const strip = {
  socket: (n, on) => ({ [`state_l${n}`]: on ? 'ON' : 'OFF' }),
  all: (on) => ({ state_l1: on ? 'ON' : 'OFF', state_l2: on ? 'ON' : 'OFF', state_l3: on ? 'ON' : 'OFF' }),
};

export const relay = {
  state: (on) => ({ state: on ? 'ON' : 'OFF' }),
};

// Przykładowe payloady dla „Własnej komendy” – do zweryfikowania z listą tematów (Osoba 1).
export const PAYLOAD_PRESETS = {
  light: [
    { label: 'Włącz', payload: { state: 'ON' } },
    { label: 'Kolor + przejście', payload: { color: { hex: '#22c55e' }, transition: 2 } },
    { label: 'Barwa 3000 K', payload: { color_temp: kelvinToMired(3000) } },
    { label: 'Efekt: oddychanie', payload: { effect: 'breathe' } },
  ],
  strip: [
    { label: 'Gniazdo 1 wł.', payload: { state_l1: 'ON' } },
    { label: 'Wszystkie wył.', payload: strip.all(false) },
  ],
  switch: [{ label: 'Wyjście wł.', payload: { state: 'ON' } }],
  vibration: [
    { label: 'Syrena wł.', payload: { alarm: 'ON' } },
    { label: 'Syrena wył.', payload: { alarm: 'OFF' } },
  ],
  access: [{ label: 'Sygnał: przyznany', payload: { led: '#22c55e', message: 'Dostęp przyznany' } }],
  other: [{ label: 'Odczyt stanu', payload: { state: '' } }],
};

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

// Przybliżony kolor światła białego o danej temperaturze barwowej (do podglądu).
export function kelvinToHex(kelvin) {
  const t = kelvin / 100;
  let r;
  let g;
  let b;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

// Kolor do podglądu żarówki na podstawie zgłoszonego stanu.
export function lightPreviewColor(state) {
  if (!state) return '#ffe9c7';
  if (state.color?.hex) return state.color.hex;
  if (state.color && typeof state.color.r === 'number') {
    const { r, g, b } = state.color;
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }
  if (state.color_temp) return kelvinToHex(miredToKelvin(state.color_temp));
  return '#ffe9c7';
}

export const isOn = (v) => v === 'ON' || v === true || v === 1;
