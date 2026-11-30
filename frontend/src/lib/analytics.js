// Analiza danych: katalog wielkości, grupowanie szeregów do wykresów i proste statystyki.
// Agregaty (średnia / min / max w przedziałach) liczy backend: GET /api/analytics/series|profile/:source.

import { dayKey } from './format.js';

const finite = (v) => Number.isFinite(v); // odrzuca też null, undefined i teksty (bez konwersji)

const HOUR = 3600e3;
const DAY = 24 * HOUR;

// Źródła danych w bazie: typ urządzenia w panelu → źródło agregatów w backendzie.
// scale = mnożnik wartości z backendu (np. W → kW); counter = licznik narastający.
export const SERIES_SOURCES = {
  env: {
    label: 'Czujniki temperatury i wilgotności',
    types: ['env'],
    metrics: {
      temperature: { label: 'Temperatura', unit: '°C', digits: 1, color: 'var(--chart-temp)' },
      humidity: { label: 'Wilgotność', unit: '%', digits: 1, color: 'var(--chart-hum)' },
    },
  },
  power: {
    label: 'Listwy zasilające',
    types: ['strip'],
    metrics: {
      power: { label: 'Moc', unit: 'W', digits: 0, color: 'var(--chart-power)' },
      voltage: { label: 'Napięcie', unit: 'V', digits: 0, color: 'var(--chart-neutral)' },
      current: { label: 'Prąd', unit: 'A', digits: 2, color: 'var(--chart-return)' },
      energy: { label: 'Licznik energii', unit: 'kWh', digits: 2, color: 'var(--chart-energy)', counter: true },
    },
  },
  heat: {
    label: 'Ciepłomierz',
    types: ['heatmeter'],
    metrics: {
      supply: { label: 'Zasilanie', unit: '°C', digits: 1, color: 'var(--chart-supply)' },
      return: { label: 'Powrót', unit: '°C', digits: 1, color: 'var(--chart-return)' },
      delta: { label: 'ΔT', unit: 'K', digits: 1, color: 'var(--chart-power)' },
      flow: { label: 'Przepływ', unit: 'l/min', digits: 2, color: 'var(--chart-hum)' },
      power: { label: 'Moc cieplna', unit: 'kW', digits: 2, scale: 0.001, color: 'var(--chart-energy)' },
      energy: { label: 'Licznik energii', unit: 'kWh', digits: 1, color: 'var(--chart-energy)', counter: true },
      battery: { label: 'Bateria', unit: '%', digits: 0, color: 'var(--chart-outdoor)' },
    },
  },
};

// Karty wykresów w widoku Historia. `on` = domyślnie włączone.
export const CHART_GROUPS = [
  { id: 'temperature', source: 'env', title: 'Temperatura', metrics: ['temperature'], on: true },
  { id: 'humidity', source: 'env', title: 'Wilgotność', metrics: ['humidity'], on: true },
  { id: 'power', source: 'power', title: 'Moc listwy', metrics: ['power'], on: true },
  { id: 'voltage', source: 'power', title: 'Napięcie sieci', metrics: ['voltage'] },
  { id: 'current', source: 'power', title: 'Prąd', metrics: ['current'] },
  { id: 'heat_temp', source: 'heat', title: 'Ciepłomierz: temperatury', metrics: ['supply', 'return'], on: true },
  { id: 'heat_power', source: 'heat', title: 'Ciepłomierz: moc cieplna', metrics: ['power'], on: true },
  { id: 'heat_flow', source: 'heat', title: 'Ciepłomierz: przepływ', metrics: ['flow'] },
  { id: 'heat_delta', source: 'heat', title: 'Ciepłomierz: różnica temperatur ΔT', metrics: ['delta'] },
  { id: 'heat_battery', source: 'heat', title: 'Ciepłomierz: bateria', metrics: ['battery'] },
];

// Kolory kolejnych urządzeń na wspólnym wykresie.
const PALETTE = ['var(--chart-temp)', 'var(--chart-hum)', 'var(--chart-energy)', 'var(--chart-outdoor)', 'var(--chart-supply)', 'var(--chart-power)', 'var(--chart-return)', 'var(--violet)'];

export const sourceOfDevice = (device) => Object.keys(SERIES_SOURCES).find((s) => SERIES_SOURCES[s].types.includes(device.type)) ?? null;

export const metricMeta = (source, metric) => SERIES_SOURCES[source]?.metrics[metric];

// Ta sama reguła co w backendzie (routes/analytics.js → pickBucket): ≤ 1000 punktów na urządzenie.
export const BUCKETS = [60, 300, 900, 3600, 86400];
export function pickBucket(requested, spanMs) {
  const spanS = Math.max(1, spanMs / 1000);
  const wanted = Number(requested);
  if (BUCKETS.includes(wanted) && spanS / wanted <= 5000) return wanted;
  return BUCKETS.find((s) => spanS / s <= 1000) ?? BUCKETS[BUCKETS.length - 1];
}

export function bucketLabel(seconds) {
  if (seconds >= 86400) return 'doba';
  if (seconds >= 3600) return 'godzina';
  return `${Math.round(seconds / 60)} min`;
}

// Poprzedni okres o tej samej długości, bezpośrednio przed zakresem.
export function previousRange({ from, to }) {
  const span = to - from;
  return { from: from - span, to: from };
}

// Znaczniki osi czasu na lokalnych północach (co n dni, najwyżej maxTicks), żeby etykiety dat się nie powtarzały.
export function dayTicks(from, to, maxTicks = 8) {
  const days = Math.ceil((to - from) / DAY);
  const step = Math.max(1, Math.ceil(days / maxTicks));
  const out = [];
  const d = new Date(from);
  d.setHours(24, 0, 0, 0);
  for (; d.getTime() <= to; d.setDate(d.getDate() + step)) out.push(d.getTime());
  return out;
}

// ---------- serie do wykresów ----------

// Definicje serii dla karty: jedna seria na każdą parę (urządzenie, wielkość).
export function seriesDefs(group, devices) {
  const metrics = group.metrics.map((m) => ({ key: m, meta: metricMeta(group.source, m) }));
  const multiDevice = devices.length > 1;
  const multiMetric = metrics.length > 1;
  // Jedno urządzenie: kolor wielkości (stały w całym panelu). Kilka urządzeń: kolor z palety wg urządzenia i wielkości.
  return devices.flatMap((device, di) =>
    metrics.map(({ key, meta }, mi) => ({
      id: `${device.id}:${key}`,
      deviceId: Number(device.id),
      metric: key,
      label: multiDevice ? (multiMetric ? `${device.name} – ${meta.label.toLowerCase()}` : device.name) : meta.label,
      color: multiDevice ? PALETTE[(di * metrics.length + mi) % PALETTE.length] : meta.color,
      unit: meta.unit,
      digits: meta.digits,
    })),
  );
}

// Wiersze z backendu → tablica { t, [id]: średnia, [id_min], [id_max], [id_band] }.
// Luki dłuższe niż 3 przedziały są oznaczane pustym punktem, żeby linia się przerywała.
export function pivotSeries(rows, defs, bucketMs) {
  const byDevice = new Map();
  for (const d of defs) {
    if (!byDevice.has(d.deviceId)) byDevice.set(d.deviceId, []);
    byDevice.get(d.deviceId).push(d);
  }
  const map = new Map();
  for (const r of rows) {
    const list = byDevice.get(r.device_id);
    if (!list) continue;
    let row = map.get(r.t);
    if (!row) {
      row = { t: r.t };
      map.set(r.t, row);
    }
    for (const d of list) {
      const v = r[d.metric];
      if (!v) continue;
      row[d.id] = v.avg;
      row[`${d.id}_min`] = v.min;
      row[`${d.id}_max`] = v.max;
      row[`${d.id}_band`] = [v.min, v.max];
    }
  }
  const sorted = [...map.values()].sort((a, b) => a.t - b.t);
  if (!bucketMs) return sorted;
  const out = [];
  sorted.forEach((row, i) => {
    out.push(row);
    const next = sorted[i + 1];
    if (next && next.t - row.t > bucketMs * 3) out.push({ t: row.t + bucketMs });
  });
  return out;
}

// ---------- statystyki ----------

// Min / średnia (ważona liczbą pomiarów) / max dla jednej wielkości jednego urządzenia.
export function statsFor(rows, deviceId, metric) {
  let n = 0;
  let sum = 0;
  let min = null;
  let max = null;
  let first = null;
  let last = null;
  for (const r of rows) {
    if (r.device_id !== deviceId) continue;
    const v = r[metric];
    if (!v) continue;
    n += r.n;
    sum += v.avg * r.n;
    min = min === null ? v.min : Math.min(min, v.min);
    max = max === null ? v.max : Math.max(max, v.max);
    if (first === null) first = v;
    last = v;
  }
  return { n, mean: n ? sum / n : null, min, max, first, last };
}

// Zmiana względem poprzedniego okresu: { abs, pct } albo null.
export function changeOf(current, previous) {
  if (!finite(current) || !finite(previous)) return null;
  const abs = current - previous;
  return { abs, pct: previous !== 0 ? abs / Math.abs(previous) : null };
}

// ---------- profil dobowo-tygodniowy ----------

// Wiersze profilu → macierz 7×24 { v, n } (średnia ważona liczbą pomiarów, gdy kilka urządzeń).
export function profileMatrix(rows, metric, deviceId = null) {
  const sum = Array.from({ length: 7 }, () => Array(24).fill(0));
  const cnt = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const r of rows) {
    if (deviceId !== null && r.device_id !== deviceId) continue;
    if (!finite(r[metric])) continue;
    sum[r.dow][r.hour] += r[metric] * r.n;
    cnt[r.dow][r.hour] += r.n;
  }
  return sum.map((row, d) => row.map((s, h) => ({ v: cnt[d][h] ? s / cnt[d][h] : null, n: cnt[d][h] })));
}

// Średnia godzinowa osobno dla dni roboczych (pn–pt) i weekendu.
export function hourProfile(matrix) {
  const avg = (days, h) => {
    let s = 0;
    let n = 0;
    for (const d of days) {
      const c = matrix[d][h];
      if (c.v !== null) {
        s += c.v * c.n;
        n += c.n;
      }
    }
    return n ? s / n : null;
  };
  return Array.from({ length: 24 }, (_, h) => ({ hour: h, weekday: avg([0, 1, 2, 3, 4], h), weekend: avg([5, 6], h) }));
}

// Zakres wartości macierzy (do skali kolorów).
export function matrixRange(matrix) {
  const vals = matrix.flat().map((c) => c.v).filter(finite);
  return vals.length ? { min: Math.min(...vals), max: Math.max(...vals) } : { min: 0, max: 1 };
}

// ---------- normalizacja odpowiedzi API ----------

// Odpowiedź /api/analytics/series → jednostki panelu (np. W → kW wg `scale` z katalogu); brak pomiarów = null.
export function normalizeSeries(source, body) {
  const metrics = SERIES_SOURCES[source]?.metrics ?? {};
  const scaled = (v, k) => (v === null || v === undefined ? null : Number(v) * (metrics[k].scale ?? 1));
  const rows = (Array.isArray(body?.rows) ? body.rows : []).map((r) => {
    const row = { t: Number(r.t), device_id: Number(r.device_id), n: Number(r.n) };
    for (const k of Object.keys(metrics)) {
      const v = r[k];
      row[k] = v && v.avg !== null && v.avg !== undefined ? { avg: scaled(v.avg, k), min: scaled(v.min, k), max: scaled(v.max, k) } : null;
    }
    return row;
  });
  const bucketS = Number(body?.bucket_s ?? 0);
  return { source, bucketS, bucketMs: bucketS * 1000, rows };
}

// Odpowiedź /api/analytics/profile (bez liczników narastających).
export function normalizeProfile(source, body) {
  const metrics = SERIES_SOURCES[source]?.metrics ?? {};
  const rows = (Array.isArray(body?.rows) ? body.rows : []).map((r) => {
    const row = { device_id: Number(r.device_id), dow: Number(r.dow), hour: Number(r.hour), n: Number(r.n) };
    for (const k of Object.keys(metrics)) {
      if (metrics[k].counter) continue;
      row[k] = r[k] === null || r[k] === undefined ? null : Number(r[k]) * (metrics[k].scale ?? 1);
    }
    return row;
  });
  return { source, rows };
}

// ---------- widok Statystyki ----------

// Wiersze wykresu dla wybranej statystyki: 'avg' | 'min' | 'max'.
export function statRows(data, defs, stat) {
  return data.map((row) => {
    const out = { t: row.t };
    for (const d of defs) out[d.id] = stat === 'avg' ? row[d.id] : row[`${d.id}_${stat}`];
    return out;
  });
}

// Najmniejszy przedział dający ≤ 100 słupków na urządzenie (słupki przy gęstszych danych są nieczytelne).
export function bucketForBars(spanMs) {
  return BUCKETS.find((s) => spanMs / 1000 / s <= 100) ?? 86400;
}

// Jak pokazać zmianę względem poprzedniego okresu: 'none' (brak danych), 'flat' (po zaokrągleniu zero), 'up', 'down'.
export function changeKind(change, digits) {
  if (!change) return 'none';
  if (Math.abs(change.abs) < 0.5 * 10 ** -digits) return 'flat';
  return change.abs > 0 ? 'up' : 'down';
}

// Tabela: jedno urządzenie × jedna wielkość (bez liczników). current / previous: { [źródło]: wiersze z backendu }.
export function buildStatsTable(current, previous, devicesBySource) {
  const out = [];
  for (const source of Object.keys(SERIES_SOURCES)) {
    const rows = current[source];
    if (!rows) continue;
    const prevRows = previous[source] ?? [];
    for (const device of devicesBySource[source] ?? []) {
      for (const [key, meta] of Object.entries(SERIES_SOURCES[source].metrics)) {
        if (meta.counter) continue;
        const s = statsFor(rows, Number(device.id), key);
        if (!s.n) continue;
        const p = statsFor(prevRows, Number(device.id), key);
        out.push({
          id: `${source}:${device.id}:${key}`,
          source,
          metricKey: key,
          device: device.name,
          location: device.location,
          metric: meta.label,
          unit: meta.unit,
          digits: meta.digits,
          ...s,
          prevMean: p.mean,
          change: changeOf(s.mean, p.mean),
        });
      }
    }
  }
  return out;
}

// Najcieplejsze i najchłodniejsze pomieszczenie wg średniej temperatury z czujników T/H.
export function pickExtremes(table) {
  const temps = table.filter((r) => r.source === 'env' && r.metricKey === 'temperature');
  if (!temps.length) return { warmest: null, coldest: null };
  return {
    warmest: temps.reduce((a, b) => (b.mean > a.mean ? b : a)),
    coldest: temps.reduce((a, b) => (b.mean < a.mean ? b : a)),
  };
}

// ---------- widok Wzorce ----------

// Wnioski z mapy 7×24: najwyższa i najniższa średnia oraz średnie dni roboczych i weekendu (ważone liczbą pomiarów).
export function matrixInsights(matrix) {
  const cells = matrix.flatMap((row, d) => row.map((c, h) => ({ d, h, ...c }))).filter((c) => c.v !== null);
  if (!cells.length) return null;
  const mean = (days) => {
    const items = cells.filter((c) => days.includes(c.d));
    const n = items.reduce((a, c) => a + c.n, 0);
    return n ? items.reduce((a, c) => a + c.v * c.n, 0) / n : null;
  };
  return {
    peak: cells.reduce((a, b) => (b.v > a.v ? b : a)),
    low: cells.reduce((a, b) => (b.v < a.v ? b : a)),
    weekday: mean([0, 1, 2, 3, 4]),
    weekend: mean([5, 6]),
  };
}

// ---------- widok Jakość danych ----------

// Dni kalendarzowe w zakresie (od najstarszego); przy długim zakresie tylko ostatnie maxDays dni.
export function daysIn({ from, to }, maxDays = 120) {
  const out = [];
  const d = new Date(Math.max(from, to - 2000 * DAY));
  d.setHours(0, 0, 0, 0);
  for (; d.getTime() <= to; d.setDate(d.getDate() + 1)) out.push(dayKey(d));
  return out.slice(-maxDays);
}

// Ciągłość raportowania jednego urządzenia: pomiary na dobę (rows z przedziałem dobowym), luki, najdłuższa przerwa.
export function qualityStats({ rows, deviceId, days, hours }) {
  const mine = rows.filter((r) => r.device_id === deviceId);
  const perDay = new Map(mine.map((r) => [dayKey(r.t), r.n]));
  const total = mine.reduce((a, r) => a + r.n, 0);
  let longest = 0;
  let run = 0;
  for (const d of days) {
    run = perDay.has(d) ? 0 : run + 1;
    longest = Math.max(longest, run);
  }
  return { perDay, total, perHour: total / hours, missing: days.filter((d) => !perDay.has(d)).length, longest };
}

export const WEEKDAY_SHORT =['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];

export { DAY, HOUR };
