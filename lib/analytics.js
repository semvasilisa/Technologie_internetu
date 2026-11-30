// ==========================================
// Analiza danych – agregaty historyczne liczone w bazie
//   GET /api/analytics/series/:source    średnia / min / max w przedziałach czasu (wykresy, statystyki)
//   GET /api/analytics/profile/:source   średnia wg dnia tygodnia i godziny (mapy cieplne)
// :source = env (czujniki T/H) | power (listwa) | heat (ciepłomierz).
// Surowe endpointy (/readings, /heatmeter/readings) zwracają najwyżej 20 000 najnowszych wierszy,
// więc dłuższy zakres byłby po cichu obcięty. Tu wiersze są grupowane w SQL, a liczba punktów
// jest ograniczona (domyślnie ≤ 1000 na urządzenie).
// Trasy: routes/analytics.js (podłącza bazę).
// ==========================================
const express = require('express');
const { dbError, parseRange, num, round } = require('./http');

// Nazwa wielkości w odpowiedzi → kolumna w tabeli. `counter` = licznik narastający (średnia nie ma sensu).
const SOURCES = {
    env: {
        table: 'env_readings',
        metrics: { temperature: { col: 'temperature_c' }, humidity: { col: 'humidity_rh' }, pressure: { col: 'pressure_hpa' } }
    },
    power: {
        table: 'energy_readings',
        metrics: { power: { col: 'power_w' }, voltage: { col: 'voltage_v' }, current: { col: 'current_a' }, energy: { col: 'energy_kwh', counter: true } }
    },
    heat: {
        table: 'heat_meter_readings',
        metrics: {
            supply: { col: 'temp_supply_c' },
            return: { col: 'temp_return_c' },
            delta: { col: 'delta_t_c' },
            flow: { col: 'flow_rate_lpm' },
            power: { col: 'thermal_power_w' },
            energy: { col: 'total_energy_kwh', counter: true },
            battery: { col: 'battery_percent' }
        }
    }
};

const BUCKETS = [60, 300, 900, 3600, 86400]; // sekundy: minuta, 5 min, 15 min, godzina, doba
const AUTO_MAX_POINTS = 1000; // docelowa liczba punktów na urządzenie przy bucket=auto
const HARD_MAX_POINTS = 5000; // powyżej tego wybrany przedział jest zastępowany automatycznym
const MAX_DEVICES = 20;

// Początek przedziału (sekundy Unix). Doba liczona wg północy w strefie bazy, reszta wg epoki.
function bucketSql(seconds) {
    if (seconds === 86400) return "UNIX_TIMESTAMP(DATE_FORMAT(recorded_at, '%Y-%m-%d 00:00:00'))";
    return `CAST(FLOOR(UNIX_TIMESTAMP(recorded_at) / ${seconds}) AS UNSIGNED) * ${seconds}`;
}

// bucket = auto albo liczba sekund z BUCKETS; zbyt drobny przedział dla długiego zakresu jest podnoszony.
function pickBucket(requested, spanMs) {
    const spanS = Math.max(1, spanMs / 1000);
    const wanted = Number(requested);
    if (BUCKETS.includes(wanted) && spanS / wanted <= HARD_MAX_POINTS) return wanted;
    return BUCKETS.find((s) => spanS / s <= AUTO_MAX_POINTS) ?? BUCKETS[BUCKETS.length - 1];
}

// „1,2,3” → [1, 2, 3]; wartości niecałkowite lub ≤ 0 są pomijane, najwyżej MAX_DEVICES.
function parseDeviceIds(value) {
    return String(value)
        .split(',')
        .map((v) => Number(v))
        .filter((v) => Number.isInteger(v) && v > 0)
        .slice(0, MAX_DEVICES);
}

// Zapytanie o agregaty. Nazwy tabel i kolumn pochodzą wyłącznie z SOURCES, a przedział jest liczbą z BUCKETS.
function buildSeriesQuery(source, { from, to, bucketS, ids = [] }) {
    const columns = Object.entries(source.metrics).flatMap(([k, m]) => [`AVG(${m.col}) AS \`${k}_avg\``, `MIN(${m.col}) AS \`${k}_min\``, `MAX(${m.col}) AS \`${k}_max\``]);
    const params = [from, to];
    if (ids.length) params.push(ids);
    const sql = `SELECT device_id, ${bucketSql(bucketS)} AS t, COUNT(*) AS n, ${columns.join(', ')}
             FROM ${source.table}
             WHERE recorded_at BETWEEN ? AND ? ${ids.length ? 'AND device_id IN (?)' : ''}
             GROUP BY device_id, t
             ORDER BY t, device_id
             LIMIT 100000`;
    return { sql, params };
}

// Zapytanie o profil dzień tygodnia (0 = poniedziałek) × godzina; liczniki narastające są pomijane.
function buildProfileQuery(source, { from, to, ids = [] }) {
    const columns = Object.entries(source.metrics)
        .filter(([, m]) => !m.counter)
        .map(([k, m]) => `AVG(${m.col}) AS \`${k}\``);
    const params = [from, to];
    if (ids.length) params.push(ids);
    const sql = `SELECT device_id, WEEKDAY(recorded_at) AS dow, HOUR(recorded_at) AS hour, COUNT(*) AS n, ${columns.join(', ')}
             FROM ${source.table}
             WHERE recorded_at BETWEEN ? AND ? ${ids.length ? 'AND device_id IN (?)' : ''}
             GROUP BY device_id, dow, hour
             ORDER BY device_id, dow, hour`;
    return { sql, params };
}

// Wartość agregatu z kolumny DECIMAL (mysql2 zwraca tekst) albo null.
const stat = (value) => round(num(value), 3);

// Wiersze z bazy → odpowiedź API (t w ms; wielkość bez pomiarów = null).
function formatSeriesRows(source, rows) {
    const keys = Object.keys(source.metrics);
    return rows.map((r) => {
        const row = { t: Number(r.t) * 1000, device_id: r.device_id, n: Number(r.n) };
        for (const k of keys) {
            const avg = stat(r[`${k}_avg`]);
            row[k] = avg === null ? null : { avg, min: stat(r[`${k}_min`]), max: stat(r[`${k}_max`]) };
        }
        return row;
    });
}

function formatProfileRows(source, rows) {
    const keys = Object.keys(source.metrics).filter((k) => !source.metrics[k].counter);
    return rows.map((r) => {
        const row = { device_id: r.device_id, dow: Number(r.dow), hour: Number(r.hour), n: Number(r.n) };
        for (const k of keys) row[k] = stat(r[k]);
        return row;
    });
}

function createRouter(db) {
    const router = express.Router();

    const findSource = (req, res) => {
        const source = Object.hasOwn(SOURCES, req.params.source) ? SOURCES[req.params.source] : null;
        if (!source) {
            res.status(404).json({ error: `Nieznane źródło danych „${req.params.source}” (dostępne: ${Object.keys(SOURCES).join(', ')})` });
            return null;
        }
        return source;
    };

    router.get('/analytics/series/:source', async (req, res) => {
        const source = findSource(req, res);
        if (!source) return;
        const { from, to } = parseRange(req.query, 7);
        const bucketS = pickBucket(req.query.bucket, to - from);
        const { sql, params } = buildSeriesQuery(source, { from, to, bucketS, ids: parseDeviceIds(req.query.device_id) });
        try {
            const [rows] = await db.query(sql, params);
            res.json({ source: req.params.source, bucket_s: bucketS, from: from.toISOString(), to: to.toISOString(), rows: formatSeriesRows(source, rows) });
        } catch (error) {
            dbError(res, error, 'Błąd liczenia agregatów');
        }
    });

    // Średnia wielkości wg dnia tygodnia (0 = poniedziałek) i godziny (0–23) w zadanym zakresie.
    router.get('/analytics/profile/:source', async (req, res) => {
        const source = findSource(req, res);
        if (!source) return;
        const { from, to } = parseRange(req.query, 28);
        const { sql, params } = buildProfileQuery(source, { from, to, ids: parseDeviceIds(req.query.device_id) });
        try {
            const [rows] = await db.query(sql, params);
            res.json({ source: req.params.source, from: from.toISOString(), to: to.toISOString(), rows: formatProfileRows(source, rows) });
        } catch (error) {
            dbError(res, error, 'Błąd liczenia profilu dobowego');
        }
    });

    return router;
}

module.exports = { createRouter, SOURCES, BUCKETS, bucketSql, pickBucket, parseDeviceIds, buildSeriesQuery, buildProfileQuery, formatSeriesRows, formatProfileRows };
