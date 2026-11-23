// Statystyka i proste algorytmy analizy danych używane w widokach i raportach.
import { dayKey, parseDayKey } from './format.js';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

export function summarize(values) {
  const xs = values.filter(finite);
  if (!xs.length) return { count: 0, min: null, max: null, mean: null, std: null, sum: 0 };
  const sum = xs.reduce((a, b) => a + b, 0);
  const mean = sum / xs.length;
  const variance = xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length;
  return { count: xs.length, min: Math.min(...xs), max: Math.max(...xs), mean, std: Math.sqrt(variance), sum };
}

export function summarizeBy(points, key) {
  return summarize(points.map((p) => p[key]));
}

// Grupowanie po dniu kalendarzowym. agg: 'mean' | 'sum' | 'min' | 'max' | 'count' | 'last'.
export function groupByDay(points, keys, agg = 'mean') {
  const map = new Map();
  for (const p of points) {
    const k = dayKey(p.t);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(p);
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([day, items]) => {
      const row = { day, t: parseDayKey(day), count: items.length };
      for (const key of keys) {
        const vals = items.map((i) => i[key]).filter(finite);
        if (!vals.length) {
          row[key] = null;
          continue;
        }
        if (agg === 'sum') row[key] = vals.reduce((a, b) => a + b, 0);
        else if (agg === 'min') row[key] = Math.min(...vals);
        else if (agg === 'max') row[key] = Math.max(...vals);
        else if (agg === 'last') row[key] = vals[vals.length - 1];
        else row[key] = vals.reduce((a, b) => a + b, 0) / vals.length;
      }
      return row;
    });
}

// Uzupełnia brakujące dni zakresu pustym wierszem (np. 0 zdarzeń), żeby oś czasu była ciągła.
export function fillDays(rows, from, to, empty) {
  const byDay = new Map(rows.map((r) => [r.day ?? dayKey(r.t), r]));
  const out = [];
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  for (; d.getTime() <= to; d.setDate(d.getDate() + 1)) {
    const k = dayKey(d);
    out.push(byDay.get(k) ?? { day: k, t: d.getTime(), ...empty });
  }
  return out;
}

// Statystyki dzienne (min/średnia/max) dla jednej wielkości.
export function dailyRange(points, key) {
  const map = new Map();
  for (const p of points) {
    if (!finite(p[key])) continue;
    const k = dayKey(p.t);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(p[key]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([day, vals]) => ({
      day,
      t: parseDayKey(day),
      min: Math.min(...vals),
      max: Math.max(...vals),
      mean: vals.reduce((a, b) => a + b, 0) / vals.length,
      count: vals.length,
    }));
}

// Redukcja liczby punktów do wykresu (średnia w kubełkach czasowych).
export function downsample(points, keys, maxPoints = 400) {
  if (points.length <= maxPoints) return points;
  const size = Math.ceil(points.length / maxPoints);
  const out = [];
  for (let i = 0; i < points.length; i += size) {
    const chunk = points.slice(i, i + size);
    const row = { t: chunk[Math.floor(chunk.length / 2)].t };
    for (const key of keys) {
      const vals = chunk.map((c) => c[key]).filter(finite);
      row[key] = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    }
    out.push(row);
  }
  return out;
}

export function movingAverage(points, key, window = 6, outKey = `${key}_ma`) {
  return points.map((p, i) => {
    const slice = points.slice(Math.max(0, i - window + 1), i + 1).map((x) => x[key]).filter(finite);
    return { ...p, [outKey]: slice.length ? slice.reduce((a, b) => a + b, 0) / slice.length : null };
  });
}

export function pearson(xs, ys) {
  const pairs = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => finite(x) && finite(y));
  const n = pairs.length;
  if (n < 3) return null;
  const mx = pairs.reduce((a, [x]) => a + x, 0) / n;
  const my = pairs.reduce((a, [, y]) => a + y, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (const [x, y] of pairs) {
    num += (x - mx) * (y - my);
    dx += (x - mx) ** 2;
    dy += (y - my) ** 2;
  }
  if (!dx || !dy) return null;
  return num / Math.sqrt(dx * dy);
}

export function linearRegression(xs, ys) {
  const pairs = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => finite(x) && finite(y));
  const n = pairs.length;
  if (n < 2) return null;
  const mx = pairs.reduce((a, [x]) => a + x, 0) / n;
  const my = pairs.reduce((a, [, y]) => a + y, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (const [x, y] of pairs) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
  }
  if (!sxx) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const r = pearson(xs, ys);
  return { slope, intercept, r2: r === null ? null : r * r, predict: (x) => intercept + slope * x };
}

// Trend liniowy w jednostkach na dobę.
export function trendPerDay(points, key) {
  const reg = linearRegression(points.map((p) => p.t / 86400e3), points.map((p) => p[key]));
  return reg ? reg.slope : null;
}

// Wartości odstające wg z-score.
export function anomalies(points, key, threshold = 2.5) {
  const s = summarizeBy(points, key);
  if (!s.std) return [];
  return points.filter((p) => finite(p[key]) && Math.abs((p[key] - s.mean) / s.std) >= threshold);
}

export function describeCorrelation(r) {
  if (r === null || r === undefined) return 'brak wystarczających danych';
  const a = Math.abs(r);
  const strength = a >= 0.8 ? 'bardzo silna' : a >= 0.6 ? 'silna' : a >= 0.4 ? 'umiarkowana' : a >= 0.2 ? 'słaba' : 'brak istotnej';
  if (a < 0.2) return 'brak istotnej korelacji';
  return `${strength} korelacja ${r < 0 ? 'ujemna' : 'dodatnia'}`;
}

// Udział czasu w zadanym przedziale (np. strefa komfortu).
export function shareInRange(points, key, lo, hi) {
  const vals = points.map((p) => p[key]).filter(finite);
  if (!vals.length) return null;
  return vals.filter((v) => v >= lo && v <= hi).length / vals.length;
}

export function percentile(values, p) {
  const xs = values.filter(finite).sort((a, b) => a - b);
  if (!xs.length) return null;
  const idx = (xs.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return xs[lo] + (xs[hi] - xs[lo]) * (idx - lo);
}

// Macierz 7×24 (dzień tygodnia × godzina) – liczba zdarzeń.
export function weekHourMatrix(timestamps) {
  const m = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const ts of timestamps) {
    const d = new Date(ts);
    const wd = (d.getDay() + 6) % 7; // 0 = poniedziałek
    m[wd][d.getHours()] += 1;
  }
  return m;
}

const minutesOfDay = (ts) => {
  const d = new Date(ts);
  return d.getHours() * 60 + d.getMinutes();
};

// Uczenie harmonogramu: typowe godziny przyjścia i wyjścia na podstawie historii obecności.
// Wejście: zdarzenia z polem t i flagą present (true = obecność wykryta / wejście).
export function learnSchedule(events) {
  const byDay = new Map();
  for (const e of events) {
    const k = dayKey(e.t);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(e);
  }
  const arrivals = [];
  const departures = [];
  const activeWeekdays = new Map();
  for (const [day, items] of byDay) {
    const present = items.filter((i) => i.present);
    if (!present.length) continue;
    const wd = new Date(parseDayKey(day)).getDay();
    activeWeekdays.set(wd, (activeWeekdays.get(wd) ?? 0) + 1);
    arrivals.push(Math.min(...present.map((i) => minutesOfDay(i.t))));
    departures.push(Math.max(...items.map((i) => minutesOfDay(i.t))));
  }
  if (arrivals.length < 3) return null;
  const totalDays = byDay.size;
  const weeks = Math.max(1, totalDays / 7);
  const days = [...activeWeekdays.entries()]
    .filter(([, n]) => n / weeks >= 0.5)
    .map(([wd]) => wd)
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)); // od poniedziałku
  return {
    days,
    arrival: percentile(arrivals, 0.1),
    arrivalMedian: percentile(arrivals, 0.5),
    departure: percentile(departures, 0.9),
    departureMedian: percentile(departures, 0.5),
    sampleDays: arrivals.length,
  };
}
