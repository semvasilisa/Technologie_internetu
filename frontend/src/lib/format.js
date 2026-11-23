// Formatowanie liczb i dat w polskim formacie.

const nf = new Map();

export function fmtNum(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '–';
  const key = digits;
  if (!nf.has(key)) {
    nf.set(key, new Intl.NumberFormat('pl-PL', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
  }
  return nf.get(key).format(Number(value));
}

export function fmtInt(value) {
  return fmtNum(value, 0);
}

export function fmtPct(value, digits = 0) {
  if (value === null || value === undefined) return '–';
  return `${fmtNum(value * 100, digits)}%`;
}

const dtf = new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const df = new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dShort = new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit' });
const tf = new Intl.DateTimeFormat('pl-PL', { hour: '2-digit', minute: '2-digit' });
const tfs = new Intl.DateTimeFormat('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const wd = new Intl.DateTimeFormat('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
const wdShort = new Intl.DateTimeFormat('pl-PL', { weekday: 'short' });

const toDate = (v) => (v instanceof Date ? v : new Date(v));
const valid = (v) => v !== null && v !== undefined && !Number.isNaN(toDate(v).getTime());

export const fmtDateTime = (v) => (valid(v) ? dtf.format(toDate(v)) : '–');
export const fmtDate = (v) => (valid(v) ? df.format(toDate(v)) : '–');
export const fmtDayShort = (v) => (valid(v) ? dShort.format(toDate(v)) : '–');
export const fmtTime = (v) => (valid(v) ? tf.format(toDate(v)) : '–');
export const fmtTimeSec = (v) => (valid(v) ? tfs.format(toDate(v)) : '–');
export const fmtWeekday = (v) => (valid(v) ? wd.format(toDate(v)) : '–');
export const fmtWeekdayShort = (v) => (valid(v) ? wdShort.format(toDate(v)) : '–');

// Polska odmiana: plural(1, 'odmowa', 'odmowy', 'odmów').
export function plural(n, one, few, many) {
  const a = Math.abs(n);
  if (a === 1) return one;
  const d = a % 10;
  const t = a % 100;
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many;
}

export function fmtRelative(v) {
  if (!valid(v)) return 'brak danych';
  const diff = Date.now() - toDate(v).getTime();
  const s = Math.round(diff / 1000);
  if (s < 0) return 'przed chwilą';
  if (s < 45) return 'przed chwilą';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min temu`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} godz. temu`;
  const d = Math.round(h / 24);
  return d === 1 ? 'wczoraj' : `${d} dni temu`;
}

// Etykieta osi czasu zależna od długości zakresu.
export function timeTickFormatter(spanMs) {
  if (spanMs <= 36 * 3600e3) return (t) => fmtTime(t);
  return (t) => fmtDayShort(t);
}

export function fmtMinutesOfDay(min) {
  if (min === null || min === undefined || Number.isNaN(min)) return '–';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return `${String(h).padStart(2, '0')}:${String(m === 60 ? 0 : m).padStart(2, '0')}`;
}

// Lokalny klucz dnia RRRR-MM-DD (bez przesunięć UTC).
export function dayKey(v) {
  const d = toDate(v);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseDayKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}
