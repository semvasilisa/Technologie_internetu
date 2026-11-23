// Opisy zdarzeń z wejść binarnych i czujników (pole `action` z Zigbee2MQTT).

export const EVENT_TYPES = {
  button: { label: 'Przyciski', tone: 'violet' },
  occupancy: { label: 'Obecność', tone: 'info' },
  vibration: { label: 'Wibracje', tone: 'warning' },
  alarm: { label: 'Alarm / syrena', tone: 'danger' },
};

const ACTIONS = {
  occupied: 'Wykryto obecność',
  vacant: 'Brak obecności',
  vibration: 'Wykryto wibracje',
  siren_on: 'Uruchomiono syrenę',
  single: 'Naciśnięcie',
  double: 'Podwójne naciśnięcie',
  long: 'Przytrzymanie',
};

const KINDS = { single: 'pojedyncze', double: 'podwójne', hold: 'przytrzymanie' };

// TS0044: akcje 1_single … 4_hold (4 przyciski × 3 gesty = 12 scen).
export const SCENE_RE = /^(\d)_(single|double|hold)$/;

export function eventText(e) {
  if (ACTIONS[e.action]) return ACTIONS[e.action];
  const m = SCENE_RE.exec(e.action ?? '');
  if (m) return `Przycisk ${m[1]} – ${KINDS[m[2]]}`;
  return e.action ?? e.type ?? 'Zdarzenie';
}
