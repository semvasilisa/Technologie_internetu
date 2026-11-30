// Agregacje zdarzeń i prób dostępu do widoku „Aktywność” (czyste funkcje, bez Reacta).
import { dayKey, parseDayKey } from './format.js';
import { fillDays } from './stats.js';

// Liczba elementów na dobę wg klucza: items → wiersze { day, t, [klucz]: liczba } z uzupełnionymi pustymi dobami.
// keys: [{ key }]; keyOf(item) zwraca klucz kubełka albo wartość spoza keys (wtedy element jest pomijany).
export function dailyCounts(items, keyOf, keys, range) {
  const empty = Object.fromEntries(keys.map((k) => [k.key, 0]));
  const map = new Map();
  for (const it of items) {
    const day = dayKey(it.t);
    if (!map.has(day)) map.set(day, { day, t: parseDayKey(day), ...empty });
    const k = keyOf(it);
    if (k && k in map.get(day)) map.get(day)[k] += 1;
  }
  return fillDays([...map.values()], range.from, range.to, empty);
}

// Zlicza elementy wg etykiety: Map(etykieta → liczba); elementy bez etykiety są pomijane.
export function countBy(items, labelOf) {
  const m = new Map();
  for (const it of items) {
    const label = labelOf(it);
    if (label === null || label === undefined || label === '') continue;
    m.set(label, (m.get(label) ?? 0) + 1);
  }
  return m;
}

// Najczęstsze etykiety: [{ label, value }], malejąco, najwyżej n.
export function topCounts(counts, n = 6) {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([label, value]) => ({ label, value }));
}

// Rozkład godzinowy: wejścia (granted), odmowy i wykrycia obecności wg godziny doby.
export function hourlyActivity(logs, events) {
  const rows = Array.from({ length: 24 }, (_, hour) => ({ hour, granted: 0, refused: 0, occupancy: 0 }));
  for (const l of logs) rows[new Date(l.t).getHours()][l.result === 'granted' ? 'granted' : 'refused'] += 1;
  for (const e of events) if (e.type === 'occupancy' && e.action === 'occupied') rows[new Date(e.t).getHours()].occupancy += 1;
  return rows;
}

// Przedziały „obecność wykryta”: occupied → vacant; ostatni otwarty przedział kończy się na `until`.
export function occupancySegments(events, until) {
  const out = [];
  let start = null;
  for (const e of events) {
    if (e.action === 'occupied' && start === null) start = e.t;
    else if (e.action === 'vacant' && start !== null) {
      out.push({ start, end: e.t });
      start = null;
    }
  }
  if (start !== null) out.push({ start, end: until });
  return out;
}
