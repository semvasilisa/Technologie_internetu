// Słowniki modułu kontroli dostępu (RFID / PIN).

export const ROLES = {
  admin: {
    label: 'Administrator',
    tone: 'violet',
    description: 'Wszystkie strefy, całą dobę, zarządzanie użytkownikami.',
    preset: { zones: ['main', 'r101', 'office', 'server', 'tech'], schedule: { days: [1, 2, 3, 4, 5, 6, 0], from: '00:00', to: '23:59' } },
  },
  employee: {
    label: 'Pracownik',
    tone: 'accent',
    description: 'Przypisane strefy w godzinach pracy.',
    preset: { zones: ['main', 'r101', 'office'], schedule: { days: [1, 2, 3, 4, 5], from: '07:00', to: '18:00' } },
  },
  service: {
    label: 'Serwis',
    tone: 'warning',
    description: 'Pomieszczenia techniczne, także poza godzinami pracy.',
    preset: { zones: ['main', 'server', 'tech'], schedule: { days: [1, 2, 3, 4, 5, 6], from: '06:00', to: '22:00' } },
  },
  guest: {
    label: 'Gość',
    tone: 'neutral',
    description: 'Tylko wejście główne, ograniczony czas ważności.',
    preset: { zones: ['main'], schedule: { days: [1, 2, 3, 4, 5], from: '09:00', to: '16:00' } },
  },
};

export const ZONES = [
  { id: 'main', label: 'Wejście główne' },
  { id: 'r101', label: 'Sala 101' },
  { id: 'office', label: 'Biuro 102' },
  { id: 'server', label: 'Serwerownia' },
  { id: 'tech', label: 'Węzeł cieplny' },
];

export const zoneLabel = (id) => ZONES.find((z) => z.id === id)?.label ?? id;

export const WEEKDAYS = [
  { id: 1, short: 'Pn' },
  { id: 2, short: 'Wt' },
  { id: 3, short: 'Śr' },
  { id: 4, short: 'Cz' },
  { id: 5, short: 'Pt' },
  { id: 6, short: 'So' },
  { id: 0, short: 'Nd' },
];

// Wyniki próby dostępu – te same klucze w logach i w konfiguracji sygnalizacji.
export const RESULTS = {
  granted: { label: 'Przyznany', tone: 'success' },
  denied: { label: 'Odmowa', tone: 'danger' },
  unknown_card: { label: 'Nieznana karta', tone: 'warning' },
  outside_hours: { label: 'Poza godzinami', tone: 'violet' },
  blocked: { label: 'Konto zablokowane', tone: 'neutral' },
};

export const METHODS = {
  rfid: 'Karta RFID',
  pin: 'Kod PIN',
  rfid_pin: 'Karta + PIN',
};

export const BUZZER_PATTERNS = {
  none: 'Bez dźwięku',
  short: 'Krótki',
  double: 'Podwójny',
  long: 'Długi',
};

export const DEFAULT_SIGNALS = {
  granted: { color: '#22c55e', message: 'Dostęp przyznany. Witaj, {imie}!', duration_s: 3, buzzer: 'short' },
  denied: { color: '#ef4444', message: 'Odmowa dostępu', duration_s: 4, buzzer: 'long' },
  unknown_card: { color: '#f59e0b', message: 'Nieznana karta – zgłoś się do recepcji', duration_s: 4, buzzer: 'double' },
  outside_hours: { color: '#8b5cf6', message: 'Poza godzinami dostępu', duration_s: 4, buzzer: 'double' },
  blocked: { color: '#64748b', message: 'Konto zablokowane – skontaktuj się z administratorem', duration_s: 5, buzzer: 'long' },
};

export function scheduleLabel(schedule) {
  if (!schedule) return '–';
  const days = schedule.days ?? [];
  const all = days.length === 7;
  const work = days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d));
  const dayText = all ? 'Codziennie' : work ? 'Pn–Pt' : WEEKDAYS.filter((d) => days.includes(d.id)).map((d) => d.short).join(', ');
  const hours = schedule.from === '00:00' && schedule.to === '23:59' ? 'całą dobę' : `${schedule.from}–${schedule.to}`;
  return `${dayText}, ${hours}`;
}

export const UID_RE = /^([0-9A-F]{2}[:\- ]?){3,9}[0-9A-F]{2}$/i;
export const PIN_RE = /^\d{4,8}$/;

export function normalizeUid(uid) {
  if (!uid) return null;
  const hex = uid.replace(/[^0-9a-f]/gi, '').toUpperCase();
  return hex.match(/.{1,2}/g)?.join(':') ?? null;
}

// Reguła decyzji dostępu – ta sama logika powinna działać w backendzie / module RFID (Osoba 2 i 6).
export function evaluateAccess(user, { zone = 'main', at = new Date() } = {}) {
  if (!user) return 'unknown_card';
  if (!user.active) return 'blocked';
  if (user.valid_until && new Date(`${user.valid_until}T23:59:59`) < at) return 'blocked';
  if (!(user.zones ?? []).includes(zone)) return 'denied';
  const s = user.schedule;
  if (s) {
    const hm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
    if (!(s.days ?? []).includes(at.getDay()) || hm < s.from || hm > s.to) return 'outside_hours';
  }
  return 'granted';
}

export function userStatus(user) {
  if (!user.active) return { key: 'blocked', label: 'Zablokowany', tone: 'neutral' };
  if (user.valid_until && new Date(`${user.valid_until}T23:59:59`) < new Date()) return { key: 'expired', label: 'Wygasł', tone: 'warning' };
  return { key: 'active', label: 'Aktywny', tone: 'success' };
}

export function fillTemplate(message, user) {
  const first = user?.name?.split(' ')[0] ?? 'Anna';
  return (message ?? '').replaceAll('{imie}', first).replaceAll('{imię}', first);
}
