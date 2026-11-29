// ==========================================
// Automatyzacje „Jeżeli → To” (tabela automations)
// Warunek – trigger_type / trigger_config:
//   BUTTON_ACTION    { device_id, action }                       akcja przycisku/pilota z Zigbee2MQTT, np. "1_single"
//   SENSOR_THRESHOLD { device_id, metric, operator, value }      pole z raportu czujnika, np. temperature < 20;
//                                                                 działa przy przejściu warunku z fałszu na prawdę
//   TIME_SCHEDULE    { time: "07:30", days: [1,2,3,4,5] }        o godzinie w wybrane dni (0 = niedziela)
//   ACCESS_EVENT     { result: granted|refused|any, device_id? }  decyzja czytnika RFID/PIN
// Akcja – action_config: { device_id, payload, label } – komenda Zigbee2MQTT wysyłana do urządzenia.
// ==========================================
const db = require('../db');
const mqtt = require('../mqtt');
const { describeError } = require('./http');

const TRIGGER_TYPES = ['BUTTON_ACTION', 'SENSOR_THRESHOLD', 'TIME_SCHEDULE', 'ACCESS_EVENT'];
const OPERATORS = ['<', '>', '=', '!='];
const ACCESS_RESULTS = ['granted', 'refused', 'any'];
const RELOAD_MS = 60e3; // reguły z bazy odświeżamy co minutę (zmiany z panelu – od razu)
const TICK_MS = 20e3; // harmonogram sprawdzany kilka razy na minutę
const COOLDOWN_MS = 2e3; // ta sama reguła najwyżej raz na 2 s – chroni przed zapętleniem reguł

let rules = [];
let started = false;
let lastLoadError = 0;
const lastCondition = new Map(); // automation_id → ostatni wynik warunku progowego
const lastScheduled = new Map(); // automation_id → „RRRR-MM-DD GG:MM” ostatniego uruchomienia z harmonogramu
const lastFired = new Map(); // automation_id → czas ostatniego uruchomienia

const pad = (n) => String(n).padStart(2, '0');

function parseJson(value, fallback) {
    if (value === null || value === undefined) return fallback;
    if (typeof value === 'object') return value;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
}

// Wiersz tabeli automations → obiekt dla panelu (konfiguracje JSON już rozpakowane).
function toRule(row) {
    return {
        automation_id: row.automation_id,
        name: row.name,
        is_enabled: Boolean(row.is_enabled),
        is_ai_generated: Boolean(row.is_ai_generated),
        ai_confidence_score: row.ai_confidence_score === null || row.ai_confidence_score === undefined ? null : Number(row.ai_confidence_score),
        trigger_type: row.trigger_type,
        trigger_config: parseJson(row.trigger_config, {}),
        action_config: parseJson(row.action_config, {}),
        last_triggered_at: row.last_triggered_at ?? null,
        created_at: row.created_at ?? null
    };
}

async function loadRules() {
    const [rows] = await db.query('SELECT * FROM automations ORDER BY automation_id');
    rules = rows.map(toRule);
    return rules;
}

// Po zmianie lub usunięciu reguły zapominamy jej poprzedni stan (np. nowy próg).
function forget(automationId) {
    const id = Number(automationId);
    lastCondition.delete(id);
    lastScheduled.delete(id);
}

const toBool = (v) => {
    if (v === true || v === 1 || v === 'ON' || v === 'true') return true;
    if (v === false || v === 0 || v === 'OFF' || v === 'false') return false;
    return null;
};

// Wynik warunku: true / false, albo null gdy brak danych do porównania.
function compare(actual, operator, expected) {
    if (actual === undefined || actual === null) return null;
    if (typeof expected === 'boolean') {
        const a = toBool(actual);
        if (a === null) return null;
        return operator === '!=' ? a !== expected : a === expected;
    }
    const a = Number(actual);
    const e = Number(expected);
    if (!Number.isFinite(a) || !Number.isFinite(e)) return null;
    switch (operator) {
        case '<': return a < e;
        case '>': return a > e;
        case '=': return a === e;
        case '!=': return a !== e;
        default: return null;
    }
}

// Wykonanie akcji reguły: komenda do urządzenia docelowego (command_queue + MQTT) i zapis czasu.
async function runAction(rule, reason = 'uruchomiona ręcznie') {
    const action = rule.action_config;
    const [rows] = await db.query('SELECT * FROM devices WHERE device_id = ?', [action.device_id]);
    const device = rows[0];
    if (!device) {
        const error = new Error(`Urządzenie docelowe nie istnieje (device_id = ${action.device_id})`);
        error.code = 'NO_TARGET';
        throw error;
    }
    const result = await mqtt.sendCommand(device, action.payload, `automation:${rule.automation_id}`, 'AUTOMATION');
    await db.query('UPDATE automations SET last_triggered_at = NOW() WHERE automation_id = ?', [rule.automation_id]);
    rule.last_triggered_at = new Date();
    console.log(
        `[AUTOMATYZACJA] „${rule.name}” (${reason}) → ${device.friendly_name}: ${JSON.stringify(action.payload)}` +
            (result.error ? ` – nie wysłano: ${result.error.message}` : '')
    );
    return { ...result, device };
}

function fire(rule, reason) {
    const now = Date.now();
    if (now - (lastFired.get(rule.automation_id) || 0) < COOLDOWN_MS) return;
    lastFired.set(rule.automation_id, now);
    runAction(rule, reason).catch((error) => console.error(`[AUTOMATYZACJA] „${rule.name}” – błąd:`, describeError(error)));
}

// Wiadomość od urządzenia (mqtt.js → events 'device').
function onDevice({ device, payload, prev, state }) {
    for (const rule of rules) {
        if (!rule.is_enabled) continue;
        const c = rule.trigger_config;
        if (Number(c.device_id) !== device.device_id) continue;

        if (rule.trigger_type === 'BUTTON_ACTION') {
            if (typeof payload.action === 'string' && payload.action === c.action) fire(rule, `${device.friendly_name}: ${payload.action}`);
        } else if (rule.trigger_type === 'SENSOR_THRESHOLD') {
            if (payload[c.metric] === undefined) continue; // raport bez tej wielkości
            const now = compare(state[c.metric], c.operator, c.value);
            if (now === null) continue;
            let before = lastCondition.get(rule.automation_id);
            if (before === undefined) {
                // pierwszy raport od uruchomienia reguły – porównujemy z poprzednim znanym stanem urządzenia
                before = compare(prev[c.metric], c.operator, c.value);
                // zdarzenia tak/nie (obecność, wibracje): pierwsze „tak” uruchamia regułę
                if (before === null && typeof c.value === 'boolean') before = false;
            }
            lastCondition.set(rule.automation_id, now);
            if (now && before === false) fire(rule, `${device.friendly_name}: ${c.metric} ${c.operator} ${c.value}`);
        }
    }
}

// Decyzja czytnika (mqtt.js → events 'access').
function onAccess({ device, result }) {
    for (const rule of rules) {
        if (!rule.is_enabled || rule.trigger_type !== 'ACCESS_EVENT') continue;
        const c = rule.trigger_config;
        if (c.device_id && Number(c.device_id) !== device.device_id) continue;
        const match = c.result === 'any' || (c.result === 'granted' ? result === 'granted' : result !== 'granted');
        if (match) fire(rule, `${device.friendly_name}: ${result}`);
    }
}

// Harmonogram: reguły TIME_SCHEDULE uruchamiane raz w danej minucie.
function tick(now = new Date()) {
    const hm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${hm}`;
    for (const rule of rules) {
        if (!rule.is_enabled || rule.trigger_type !== 'TIME_SCHEDULE') continue;
        const c = rule.trigger_config;
        if (c.time !== hm || !(c.days || []).includes(now.getDay())) continue;
        if (lastScheduled.get(rule.automation_id) === stamp) continue;
        lastScheduled.set(rule.automation_id, stamp);
        fire(rule, `harmonogram ${hm}`);
    }
}

// Walidacja reguły z formularza panelu.
function validateAutomation(body) {
    const b = body || {};
    const errors = [];
    const id = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (!name || name.length > 100) errors.push('Podaj nazwę (do 100 znaków).');

    const type = b.trigger_type;
    const t = b.trigger_config && typeof b.trigger_config === 'object' ? b.trigger_config : {};
    let trigger = {};
    if (type === 'BUTTON_ACTION') {
        trigger = { device_id: id(t.device_id), action: typeof t.action === 'string' ? t.action.trim() : '' };
        if (!trigger.device_id) errors.push('Wybierz przycisk lub pilota.');
        if (!/^[\w-]{1,32}$/.test(trigger.action)) errors.push('Podaj akcję przycisku, np. 1_single.');
    } else if (type === 'SENSOR_THRESHOLD') {
        trigger = { device_id: id(t.device_id), metric: String(t.metric || '').trim(), operator: t.operator, value: t.value };
        if (!trigger.device_id) errors.push('Wybierz czujnik.');
        if (!/^[a-z][a-z0-9_]{0,31}$/.test(trigger.metric)) errors.push('Podaj wielkość z raportu czujnika, np. temperature.');
        if (!OPERATORS.includes(trigger.operator)) errors.push('Warunek musi być jednym z: <, >, =, !=.');
        if (typeof trigger.value === 'boolean') {
            if (!['=', '!='].includes(trigger.operator)) errors.push('Dla wartości tak/nie użyj = albo !=.');
        } else if (trigger.value === null || trigger.value === '' || !Number.isFinite(Number(trigger.value))) {
            errors.push('Wartość progu musi być liczbą.');
        } else {
            trigger.value = Number(trigger.value);
        }
    } else if (type === 'TIME_SCHEDULE') {
        const days = Array.isArray(t.days) ? [...new Set(t.days.map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort() : [];
        trigger = { time: t.time, days };
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.time || '')) errors.push('Godzina w formacie GG:MM.');
        if (!days.length) errors.push('Wybierz dni tygodnia.');
    } else if (type === 'ACCESS_EVENT') {
        trigger = { result: t.result, device_id: t.device_id ? id(t.device_id) : null };
        if (!ACCESS_RESULTS.includes(t.result)) errors.push('Wynik dostępu musi być jednym z: granted, refused, any.');
        if (t.device_id && !trigger.device_id) errors.push('Niepoprawny czytnik.');
    } else {
        errors.push(`Typ warunku musi być jednym z: ${TRIGGER_TYPES.join(', ')}.`);
    }

    const a = b.action_config && typeof b.action_config === 'object' ? b.action_config : {};
    const action = { device_id: id(a.device_id), payload: a.payload, label: typeof a.label === 'string' && a.label.trim() ? a.label.trim().slice(0, 100) : null };
    if (!action.device_id) errors.push('Wybierz urządzenie, które ma wykonać akcję.');
    if (!action.payload || typeof action.payload !== 'object' || Array.isArray(action.payload) || !Object.keys(action.payload).length) {
        errors.push('Akcja musi mieć komendę w postaci obiektu JSON, np. {"state": "ON"}.');
    } else if (JSON.stringify(action.payload).length > 2000) {
        errors.push('Komenda akcji jest za długa.');
    }

    return {
        errors,
        data: { name, is_enabled: b.is_enabled === undefined ? true : Boolean(b.is_enabled), trigger_type: type, trigger_config: trigger, action_config: action }
    };
}

// Start silnika: nasłuch zdarzeń z mqtt.js, wczytanie reguł, harmonogram.
function start() {
    if (started) return;
    started = true;
    mqtt.events.on('device', (event) => {
        try {
            onDevice(event);
        } catch (error) {
            console.error('[AUTOMATYZACJA] Błąd sprawdzania reguł:', describeError(error));
        }
    });
    mqtt.events.on('access', (event) => {
        try {
            onAccess(event);
        } catch (error) {
            console.error('[AUTOMATYZACJA] Błąd sprawdzania reguł:', describeError(error));
        }
    });
    const load = () =>
        loadRules().catch((error) => {
            if (Date.now() - lastLoadError < 10 * 60e3) return;
            lastLoadError = Date.now();
            console.error('[AUTOMATYZACJA] Nie można wczytać reguł z tabeli automations:', describeError(error));
        });
    load();
    setInterval(load, RELOAD_MS).unref();
    setInterval(() => tick(), TICK_MS).unref();
}

module.exports = { start, loadRules, forget, runAction, tick, toRule, validateAutomation, TRIGGER_TYPES };
