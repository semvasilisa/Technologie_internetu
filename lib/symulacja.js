// ==========================================
// Symulator danych historycznych (bez bazy, deterministyczny)
// Generuje wiarygodne szeregi dla zakładki „Analiza danych”: temperatura i wilgotność w trzech
// pomieszczeniach, moc i licznik energii listwy, ciepłomierz (moc z przepływu i ΔT, liczniki, bateria),
// zdarzenia z czujników oraz próby dostępu RFID. Te same ziarno i czas zawsze dają te same dane.
// Zapis do bazy: baza/symuluj.js (npm run db:symuluj).
// ==========================================
const MIN = 60e3;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// Każdy strumień losowy zależy od czasu liczonego od początku symulacji (nie od epoki), więc dane są takie same
// w każdej strefie czasowej i niezależnie od dnia uruchomienia (zmienia się tylko oś czasu).
// Urządzenia symulowane rozpoznajemy po adresie IEEE zaczynającym się od SIM- (CHAR(23) w tabeli devices).
const SIM_PREFIX = 'SIM-';
const SIM_EMAIL_DOMAIN = 'symulacja.local';

// room = nazwa pomieszczenia z baza/dane_startowe.sql (id dobierane przy zapisie)
const DEVICES = {
    env_sala: { ieee: 'SIM-ENV-SALA', name: 'Czujnik T/H – sala 101 (symulacja)', type: 'ENV_SENSOR', model: 'NOUS E5', vendor: 'NOUS', room: 'Sala 101', battery: 87 },
    env_korytarz: { ieee: 'SIM-ENV-KORYTARZ', name: 'Czujnik T/H – korytarz (symulacja)', type: 'ENV_SENSOR', model: 'NOUS E5', vendor: 'NOUS', room: 'Korytarz', battery: 18 },
    env_serwerownia: { ieee: 'SIM-ENV-SERWER', name: 'Czujnik T/H – serwerownia (symulacja)', type: 'ENV_SENSOR', model: 'NOUS E5', vendor: 'NOUS', room: 'Serwerownia', battery: 64 },
    listwa: { ieee: 'SIM-LISTWA-102', name: 'Listwa zasilająca – biuro 102 (symulacja)', type: 'BINARY_OUTPUT', model: 'NOUS A11Z', vendor: 'NOUS', room: 'Biuro 102', battery: null },
    cieplomierz: { ieee: 'SIM-CIEPLOMIERZ', name: 'Ciepłomierz – obieg CO (symulacja)', type: 'HEAT_METER', model: 'ESP32-C6 (moduł własny)', vendor: 'Zespół projektowy', room: 'Węzeł cieplny', battery: 78, custom: true },
    obecnosc: { ieee: 'SIM-OBECNOSC-101', name: 'Czujnik obecności – sala 101 (symulacja)', type: 'OTHER_SENSOR', model: 'SNZB-06P', vendor: 'SONOFF', room: 'Sala 101', battery: null },
    pilot: { ieee: 'SIM-PILOT-101', name: 'Pilot scen 4×3 (symulacja)', type: 'BINARY_INPUT', model: 'TS0044', vendor: 'Tuya', room: 'Sala 101', battery: 92 },
    wibracje: { ieee: 'SIM-WIBRACJE-SERWER', name: 'Czujnik wibracji z syreną (symulacja)', type: 'OTHER_SENSOR', model: 'NOUS E14', vendor: 'NOUS', room: 'Serwerownia', battery: 76 },
    czytnik: { ieee: 'SIM-CZYTNIK-GLOWNY', name: 'Czytnik RFID/PIN – drzwi główne (symulacja)', type: 'RFID_KEYPAD', model: 'ESP32-C6 (moduł własny)', vendor: 'Zespół projektowy', room: 'Recepcja', battery: null, custom: true, zone: 'main' },
};

// Modele pomieszczeń: temperatura zadana w pracy / poza pracą, zysk od osób, wilgotność bazowa.
const ROOMS = {
    env_sala: { setpoint: 21.6, setback: 18.2, gain: 0.7, rh: 46, occupants: true, windows: true },
    env_korytarz: { setpoint: 19.8, setback: 17.6, gain: 0.25, rh: 49, occupants: true, windows: false, outage: true },
    env_serwerownia: { fixed: 22.6, gain: 0, rh: 38, occupants: false, windows: false },
};

const USERS = [
    { key: 'u1', name: 'Anna Wiśniewska', role: 'ADMIN', uid: 'F0:51:4D:01', zones: ['main', 'r101', 'office', 'server', 'tech'], days: [1, 2, 3, 4, 5, 6, 0], from: '00:00', to: '23:59', arrival: 7.5, p: 0.95 },
    { key: 'u2', name: 'Piotr Nowak', role: 'USER', uid: 'F0:51:4D:02', zones: ['main', 'r101', 'office'], days: [1, 2, 3, 4, 5], from: '07:00', to: '18:00', arrival: 8.1, p: 0.92 },
    { key: 'u3', name: 'Katarzyna Lis', role: 'USER', uid: 'F0:51:4D:03', zones: ['main', 'r101', 'office'], days: [1, 2, 3, 4, 5], from: '07:00', to: '18:00', arrival: 8.6, p: 0.85 },
    { key: 'u4', name: 'Marek Zieliński', role: 'SERVICE', uid: 'F0:51:4D:04', zones: ['main', 'server', 'tech'], days: [1, 2, 3, 4, 5, 6], from: '06:00', to: '22:00', arrival: 9.4, p: 0.5 },
    { key: 'u5', name: 'Ewa Gość', role: 'GUEST', uid: 'F0:51:4D:05', zones: ['main'], days: [1, 2, 3, 4, 5], from: '09:00', to: '16:00', arrival: 10.2, p: 0.25 },
    { key: 'u6', name: 'Jan Zablokowany', role: 'USER', uid: 'F0:51:4D:06', zones: ['main', 'r101'], days: [1, 2, 3, 4, 5], from: '07:00', to: '18:00', arrival: 8.3, p: 0.8, blockedLastDays: 3 },
].map((u, i) => ({ ...u, email: `symulacja.${i + 1}@${SIM_EMAIL_DOMAIN}` }));

const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Skrót tekstu → liczba 32-bitowa (do niezależnych strumieni losowych dla danego klucza).
function hashSeed(seed, text) {
    let h = (2166136261 ^ seed) >>> 0;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
    return h;
}

function createSimulation({ seed = 20261130, days = 30, stepMin = 5, now = Date.now(), glitches = false } = {}) {
    if (!Number.isInteger(days) || days < 1) throw new RangeError('days musi być liczbą całkowitą ≥ 1');
    if (!Number.isInteger(stepMin) || stepMin < 1 || stepMin > 60) throw new RangeError('stepMin musi być liczbą całkowitą 1–60');

    const step = stepMin * MIN;
    const today0 = new Date(now);
    today0.setHours(0, 0, 0, 0);
    const start = today0.getTime() - (days - 1) * DAY;
    const end = Math.floor(now / step) * step;

    const rng = (key) => mulberry32(hashSeed(seed, key));
    const unit = (key) => rng(key)(); // jedna wartość [0,1) powiązana z kluczem (niezależna od kolejności wywołań)
    const dayIndex = (t) => Math.floor((t - start) / DAY);
    const hourOf = (t) => {
        const d = new Date(t);
        return d.getHours() + d.getMinutes() / 60;
    };
    const isWorkday = (t) => {
        const wd = new Date(t).getDay();
        return wd >= 1 && wd <= 5;
    };
    const dayStart = (index) => {
        const d = new Date(start);
        d.setDate(d.getDate() + index);
        return d.getTime();
    };

    // Temperatura zewnętrzna: zimowa baza + „fronty” pogodowe + cykl dobowy (min. nad ranem, max. po południu).
    const phase1 = unit('o1') * 2 * Math.PI;
    const phase2 = unit('o2') * 2 * Math.PI;
    const outdoor = (t) => {
        const day = (t - start) / DAY;
        const front = 4 * Math.sin((2 * Math.PI * day) / 9 + phase1) + 2.5 * Math.sin((2 * Math.PI * day) / 4.3 + phase2);
        const daily = 3 * Math.sin((2 * Math.PI * (hourOf(t) - 9)) / 24);
        const jitter = (unit(`oh:${Math.floor((t - start) / HOUR)}`) - 0.5) * 0.6;
        return round(3 + front + daily + jitter, 2);
    };

    // Luki w raportowaniu: kilka krótkich przerw i (dla czujnika korytarzowego) jedna przerwa dobowa.
    function gapsFor(key) {
        const out = [];
        const n = 2 + Math.floor(unit(`ng:${key}`) * 3);
        for (let i = 0; i < n; i++) {
            const at = start + unit(`gs:${key}:${i}`) * (end - start - DAY);
            out.push({ from: at, to: at + (20 + unit(`gl:${key}:${i}`) * 160) * MIN });
        }
        if (ROOMS[key].outage && days >= 7) {
            const from = dayStart(Math.floor(days * 0.4));
            out.push({ from, to: from + DAY });
        }
        return out;
    }
    const inGap = (gaps, t) => gaps.some((g) => t >= g.from && t < g.to);

    function env(key) {
        const room = ROOMS[key];
        if (!room) throw new RangeError(`Nieznany czujnik: ${key}`);
        const r = rng(`env:${key}`);
        const gaps = gapsFor(key);
        const alpha = 1 - Math.exp(-stepMin / 90); // stała czasowa ≈ 90 min
        let temp = room.fixed ?? room.setback;
        const out = [];
        for (let t = start; t <= end; t += step) {
            const h = hourOf(t);
            const work = isWorkday(t);
            const occupied = room.occupants && work && h >= 8 && h < 16.5;
            const target = room.fixed ?? (work && h >= 6 && h < 19 ? room.setpoint : room.setback);
            temp += (target + (occupied ? room.gain : 0) + 0.04 * (outdoor(t) - 5) - temp) * alpha + (r() - 0.5) * 0.12;
            let temperature = temp;
            if (room.windows && work && h >= 10.5 && h < 11.25 && unit(`win:${dayIndex(t)}`) < 0.12) {
                const windowPosition = (h - 10.5) / 0.75; // 0…1 w trakcie otwarcia okna
                temperature -= 3.2 * Math.sin(Math.PI * windowPosition); // otwarte okno
            }
            const reference = room.fixed ?? room.setpoint;
            const humidity = clamp(room.rh - (temperature - reference) * 1.8 + (occupied ? 3 : 0) + 2.5 * Math.sin(((h - 4) / 24) * 2 * Math.PI) + (r() - 0.5) * 1.2, 25, 75);
            if (inGap(gaps, t)) continue;
            out.push({ t, temperature: round(temperature, 2), humidity: round(humidity, 2) });
        }
        return out;
    }

    // Listwa: w dni robocze 7:40–17:00 obciążenie biurowe z czajnikiem, poza pracą pobór czuwania; licznik narastający [kWh].
    function power() {
        const r = rng('power');
        const out = [];
        let counter = 40;
        for (let t = start; t <= end; t += step) {
            const h = hourOf(t);
            const working = isWorkday(t) && h >= 7.67 && h < 17;
            let watts = working ? 150 + 60 * Math.sin(((h - 7.67) / 9.33) * Math.PI) + (r() - 0.5) * 40 : 6 + r() * 6;
            const kettleOn = unit(`kettle:${dayIndex(t)}:${Math.floor(h)}`) < 0.6;
            if (working && ((h >= 10 && h < 10.1) || (h >= 13 && h < 13.1)) && kettleOn) watts += 1800;
            const voltage = 231.5 + 2 * Math.sin((t - start) / (3 * HOUR)) + (r() - 0.5) * 1.2;
            counter += (watts * stepMin) / 60 / 1000;
            out.push({ t, power: round(watts, 2), voltage: round(voltage, 2), current: round(watts / voltage, 3), energy: round(counter, 4) });
        }
        return out;
    }

    // Ciepłomierz raportuje co 15 min. Q[W] = 69,78 · przepływ[l/min] · ΔT (jak w mqtt.js → saveHeat).
    function heat() {
        const r = rng('heat');
        const out = [];
        let energy = 1842.6;
        let volume = 96.4;
        const total = Math.max(1, end - start);
        for (let t = start; t <= end; t += 15 * MIN) {
            const out_t = outdoor(t);
            const h = hourOf(t);
            const comfort = isWorkday(t) && h >= 6 && h < 19 ? 1 : 0.6;
            const power = Math.max(250, 180 * Math.max(0, 19 - out_t) * comfort * (0.95 + r() * 0.1));
            const flow = clamp(2.4 + 0.12 * (18 - out_t) + (r() - 0.5) * 0.3, 1.2, 8);
            const delta = power / (69.78 * flow);
            const supply = clamp(36 + 1.4 * (18 - out_t), 36, 70) + (r() - 0.5) * 0.8;
            energy += (power * 0.25) / 1000;
            volume += (flow * 15) / 1000;
            let supplyOut = round(supply, 2);
            let returnOut = round(supply - delta, 2);
            let flowOut = round(flow, 3);
            let powerOut = round(power, 2);
            let errorFlags = 0;
            if (glitches) {
                const g = unit(`glitch:${t - start}`);
                const fault = g < 0.004 ? 'hot' : g < 0.007 ? 'noflow' : null;
                if (fault === 'hot') {
                    supplyOut = 85; // DS18B20 po resecie zwraca 85,0 °C
                    errorFlags = 1;
                } else if (fault === 'noflow') {
                    flowOut = null; // chwilowy brak odczytu przepływu
                    powerOut = null;
                    errorFlags = 2;
                }
            }
            out.push({
                t,
                supply: supplyOut,
                return: returnOut,
                delta: round(supplyOut - returnOut, 2),
                flow: flowOut,
                power: powerOut,
                energy: round(energy, 4),
                volume: round(volume, 4),
                battery: Math.round(90 - (12 * (t - start)) / total),
                errorFlags,
            });
        }
        return out;
    }

    // Zdarzenia z czujników (binary_io_logs, kierunek INPUT).
    function events() {
        const out = [];
        const push = (t, device, eventType, state, actionType, raw = null, channel = 1) => {
            if (t <= end) out.push({ t: Math.round(t), device, eventType, state, actionType, raw, channel });
        };
        for (let d = 0; d < days; d++) {
            const day0 = dayStart(d);
            const work = isWorkday(day0);
            const u = (k) => unit(`ev:${d}:${k}`);
            const weekendVisit = !work && u('w') < 0.25;
            if (work) {
                const arrive = day0 + (7.3 + u('a') * 1.3) * HOUR;
                const lunchOut = day0 + (12 + u('lo') * 0.6) * HOUR;
                const lunchIn = lunchOut + (25 + u('li') * 30) * MIN;
                const leave = day0 + (15.8 + u('l') * 1.9) * HOUR;
                push(arrive, 'obecnosc', 'OCCUPANCY', 1, 'DETECTED');
                push(lunchOut, 'obecnosc', 'OCCUPANCY', 0, 'CLEARED');
                push(lunchIn, 'obecnosc', 'OCCUPANCY', 1, 'DETECTED');
                push(leave, 'obecnosc', 'OCCUPANCY', 0, 'CLEARED');
                const presses = Math.floor(u('p') * 6);
                for (let k = 0; k < presses; k++) {
                    const button = 1 + Math.floor(u(`pb${k}`) * 4);
                    const x = u(`pk${k}`);
                    const kind = x < 0.62 ? 'single' : x < 0.86 ? 'double' : 'hold';
                    push(day0 + (8 + u(`pt${k}`) * 9) * HOUR, 'pilot', 'BUTTON', 1, { single: 'SINGLE_CLICK', double: 'DOUBLE_CLICK', hold: 'HOLD' }[kind], `${button}_${kind}`, button);
                }
            } else if (weekendVisit) {
                const t0 = day0 + (10 + u('wt') * 3) * HOUR;
                push(t0, 'obecnosc', 'OCCUPANCY', 1, 'DETECTED');
                push(t0 + (40 + u('wl') * 60) * MIN, 'obecnosc', 'OCCUPANCY', 0, 'CLEARED');
            }
            if (u('v') < 0.12) {
                const tv = day0 + u('vt') * DAY;
                push(tv, 'wibracje', 'VIBRATION', 1, 'DETECTED');
                if (u('va') < 0.4) push(tv + 5000, 'wibracje', 'ALARM', 1, 'SET_ON', 'siren_on');
            }
        }
        return out.sort((a, b) => a.t - b.t);
    }

    // Próby dostępu: wejścia pracowników, błędy PIN, nieznane karty, odmowy strefy i godzin, konto zablokowane.
    function accessLogs() {
        const out = [];
        const push = (t, user, granted, reason, opts = {}) => {
            if (t > end) return;
            out.push({ t: Math.round(t), user: user?.key ?? null, uid: opts.uid ?? user?.uid ?? null, method: opts.method ?? 'RFID', zone: opts.zone ?? 'main', granted, reason });
        };
        for (let d = 0; d < days; d++) {
            const day0 = dayStart(d);
            const wd = new Date(day0).getDay();
            const daysAgo = days - 1 - d;
            for (const user of USERS) {
                const u = (k) => unit(`ac:${d}:${user.key}:${k}`);
                if (!user.days.includes(wd)) {
                    const saturdayDenied = u('sat') < 0.04;
                    if (user.role === 'USER' && wd === 6 && saturdayDenied) push(day0 + (10 + u('st') * 2) * HOUR, user, false, 'OUTSIDE_SCHEDULE');
                    continue;
                }
                if (u('p') > user.p) continue;
                const arrival = day0 + (user.arrival + (u('j') - 0.5) * 0.7) * HOUR;
                if (daysAgo < (user.blockedLastDays ?? 0)) {
                    push(arrival, user, false, 'INACTIVE_USER');
                    continue;
                }
                push(arrival, user, true, 'NONE');
                if (u('lunch') < 0.55) push(day0 + (12.4 + u('lt') * 0.8) * HOUR, user, true, 'NONE');
                if (user.role === 'SERVICE' || (user.role === 'ADMIN' && u('srv') < 0.25)) push(arrival + (20 + u('sv') * 90) * MIN, user, true, 'NONE', { zone: 'server' });
                if (user.role === 'USER' && u('deny') < 0.03) push(arrival + (60 + u('dt') * 120) * MIN, user, false, 'ZONE_NOT_ALLOWED', { zone: 'server' });
                if (user.role === 'GUEST' && u('late') < 0.15) push(day0 + (16.3 + u('gt') * 0.8) * HOUR, user, false, 'OUTSIDE_SCHEDULE');
            }
            if (unit(`unk:${d}`) < 0.14) {
                const uid = Array.from({ length: 4 }, (_, i) => Math.floor(unit(`unk:${d}:${i}`) * 256).toString(16).padStart(2, '0').toUpperCase()).join(':');
                push(day0 + (7 + unit(`unkt:${d}`) * 11) * HOUR, null, false, 'UNKNOWN_CREDENTIAL', { uid });
            }
        }
        return out.sort((a, b) => a.t - b.t);
    }

    return { options: { seed, days, stepMin, now, glitches }, start, end, outdoor, env, power, heat, events, accessLogs };
}

// Argumenty wiersza poleceń baza/symuluj.js. Zwraca { options, errors }.
function parseArgs(argv) {
    const o = { days: 30, stepMin: 5, seed: 20261130, glitches: false, yes: false, remove: false, help: false };
    const errors = [];
    const intArg = (name, raw, min, max) => {
        const n = Number(raw);
        if (!Number.isInteger(n) || n < min || n > max) {
            errors.push(`${name}: oczekiwano liczby całkowitej ${min}–${max}, podano „${raw ?? ''}”`);
            return null;
        }
        return n;
    };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--dni') o.days = intArg('--dni', argv[++i], 1, 365) ?? o.days;
        else if (a === '--krok') o.stepMin = intArg('--krok', argv[++i], 1, 60) ?? o.stepMin;
        else if (a === '--ziarno') o.seed = intArg('--ziarno', argv[++i], 0, 2147483647) ?? o.seed;
        else if (a === '--usterki') o.glitches = true;
        else if (a === '--tak') o.yes = true;
        else if (a === '--usun') o.remove = true;
        else if (a === '--pomoc' || a === '-h') o.help = true;
        else errors.push(`Nieznany argument: ${a}`);
    }
    return { options: o, errors };
}

module.exports = { createSimulation, parseArgs, DEVICES, ROOMS, USERS, SIM_PREFIX, SIM_EMAIL_DOMAIN, mulberry32, hashSeed };
