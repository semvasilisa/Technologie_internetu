// Ustawienia panelu trzymane w localStorage (per przeglądarka). Prosty store z subskrypcją,
// czytany w komponentach przez hook useSettings().

const KEY = 'zigbee-hub.settings.v1';

// W trybie deweloperskim (npm run dev) backend działa obok na porcie 3000. Zbudowany panel jest
// serwowany przez ten sam Express co API, więc wtedy wystarczy pusty adres (te same host i port).
export const DEFAULT_API_URL = import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? 'http://localhost:3000' : '');

export const API_PRESETS = [
  { label: 'Ten komputer', url: 'http://localhost:3000' },
  { label: 'Raspberry Pi (lab)', url: 'http://192.168.0.103:3000' },
];

export const WEATHER_PRESETS = [
  { name: 'Wrocław', lat: 51.11, lon: 17.03 },
  { name: 'Warszawa', lat: 52.23, lon: 21.01 },
  { name: 'Kraków', lat: 50.06, lon: 19.94 },
  { name: 'Poznań', lat: 52.41, lon: 16.93 },
  { name: 'Gdańsk', lat: 54.35, lon: 18.65 },
];

export const DATA_MODES = {
  auto: {
    label: 'Automatyczny',
    description: 'Dane z backendu. Gdy endpoint jeszcze nie istnieje lub backend nie odpowiada – dane demo z wyraźnym oznaczeniem.',
  },
  backend: {
    label: 'Tylko backend',
    description: 'Wyłącznie prawdziwe dane. Brakujące endpointy pokazują informację, kto i co ma dopisać.',
  },
  demo: {
    label: 'Demo',
    description: 'Wszystkie widoki na danych przykładowych – do prezentacji bez sprzętu. Komendy nie trafiają do urządzeń.',
  },
};

const DEFAULTS = {
  apiUrl: DEFAULT_API_URL,
  apiKey: '',
  dataMode: 'auto',
  refreshSec: 15,
  theme: 'system',
  weather: WEATHER_PRESETS[0],
  deviceTypes: {},
  socketNames: {},
};

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
}

let current = load();
const listeners = new Set();

export function getSettings() {
  return current;
}

export function updateSettings(patch) {
  const next = typeof patch === 'function' ? patch(current) : patch;
  current = { ...current, ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // np. tryb prywatny – ustawienia działają do zamknięcia karty
  }
  listeners.forEach((fn) => fn());
}

export function resetSettings() {
  current = { ...DEFAULTS };
  try {
    localStorage.removeItem(KEY);
  } catch {
    // brak dostępu do localStorage
  }
  listeners.forEach((fn) => fn());
}

export function subscribeSettings(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
}
