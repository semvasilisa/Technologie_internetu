// ==========================================
// Zapis symulowanych danych (lib/symulacja.js) do bazy i ich usuwanie.
// Dane symulowane są oznaczone: urządzenia mają adres IEEE zaczynający się od SIM-, użytkownicy e-mail
// w domenie symulacja.local. Usunięcie urządzenia kasuje kaskadowo jego pomiary i wpisy (klucze obce).
// ==========================================
const { DEVICES, ROOMS, USERS, SIM_PREFIX, SIM_EMAIL_DOMAIN } = require('./symulacja');

const CHUNK = 4000;

async function insertChunks(conn, sql, rows) {
    for (let i = 0; i < rows.length; i += CHUNK) await conn.query(sql, [rows.slice(i, i + CHUNK)]);
    return rows.length;
}

// Usuwa wszystko, co wstawiła symulacja (i tylko to).
async function removeSimulated(conn) {
    const [devices] = await conn.query('DELETE FROM devices WHERE ieee_address LIKE ?', [`${SIM_PREFIX}%`]);
    const [users] = await conn.query('DELETE FROM users WHERE email LIKE ?', [`%@${SIM_EMAIL_DOMAIN}`]);
    return { devices: devices.affectedRows, users: users.affectedRows };
}

// Wstawia całą symulację w jednej transakcji: przy błędzie baza zostaje bez zmian (także poprzednie
// dane symulowane). Najpierw usuwa poprzednią symulację, więc ponowne uruchomienie nie dubluje danych.
async function writeSimulation(conn, sim) {
    await conn.beginTransaction();
    try {
        const counts = await insertAll(conn, sim);
        await conn.commit();
        return counts;
    } catch (error) {
        await conn.rollback();
        throw error;
    }
}

async function insertAll(conn, sim) {
    await removeSimulated(conn);

    // Karta jest unikalna w całej bazie – nie nadpisujemy ani nie kradniemy UID-u prawdziwego użytkownika.
    const [taken] = await conn.query('SELECT rfid_uid FROM access_credentials WHERE rfid_uid IN (?)', [USERS.map((u) => u.uid)]);
    if (taken.length) {
        throw new Error(`UID karty ${taken.map((r) => r.rfid_uid).join(', ')} jest już przypisany innemu użytkownikowi – symulacja nie nadpisuje prawdziwych kart.`);
    }

    const [roomRows] = await conn.query('SELECT room_id, name FROM rooms');
    const roomId = new Map(roomRows.map((r) => [r.name, r.room_id]));
    const lastSeen = new Date(sim.end);

    await conn.query(
        'INSERT INTO devices (ieee_address, friendly_name, device_type, model, vendor, room_id, is_custom_module, access_zone, battery_percent, is_online, last_seen) VALUES ?',
        [
            Object.values(DEVICES).map((d) => [d.ieee, d.name, d.type, d.model, d.vendor, roomId.get(d.room) ?? null, d.custom ? 1 : 0, d.zone ?? null, d.battery, 1, lastSeen]),
        ]
    );
    const [deviceRows] = await conn.query('SELECT device_id, ieee_address FROM devices WHERE ieee_address LIKE ?', [`${SIM_PREFIX}%`]);
    const byIeee = new Map(deviceRows.map((r) => [r.ieee_address, r.device_id]));
    const id = (key) => byIeee.get(DEVICES[key].ieee);

    const counts = {};
    let env = 0;
    for (const key of Object.keys(ROOMS)) {
        env += await insertChunks(
            conn,
            'INSERT INTO env_readings (device_id, temperature_c, humidity_rh, recorded_at) VALUES ?',
            sim.env(key).map((p) => [id(key), p.temperature, p.humidity, new Date(p.t)])
        );
    }
    counts.env_readings = env;
    counts.energy_readings = await insertChunks(
        conn,
        'INSERT INTO energy_readings (device_id, power_w, voltage_v, current_a, energy_kwh, recorded_at) VALUES ?',
        sim.power().map((p) => [id('listwa'), p.power, p.voltage, p.current, p.energy, new Date(p.t)])
    );
    counts.heat_meter_readings = await insertChunks(
        conn,
        'INSERT INTO heat_meter_readings (device_id, temp_supply_c, temp_return_c, flow_rate_lpm, thermal_power_w, total_energy_kwh, total_volume_m3, error_flags, battery_percent, recorded_at) VALUES ?',
        sim.heat().map((p) => [id('cieplomierz'), p.supply, p.return, p.flow, p.power, p.energy, p.volume, p.errorFlags, p.battery, new Date(p.t)])
    );
    counts.binary_io_logs = await insertChunks(
        conn,
        'INSERT INTO binary_io_logs (device_id, channel, io_direction, event_type, state, action_type, raw_action, triggered_by, recorded_at) VALUES ?',
        sim.events().map((e) => [id(e.device), e.channel, 'INPUT', e.eventType, e.state, e.actionType, e.raw, 'PHYSICAL', new Date(e.t)])
    );

    await conn.query('INSERT INTO users (full_name, email, role, access_zones, access_schedule, is_active) VALUES ?', [
        USERS.map((u) => [u.name, u.email, u.role, JSON.stringify(u.zones), JSON.stringify({ days: u.days, from: u.from, to: u.to }), u.blockedLastDays !== undefined ? 0 : 1]),
    ]);
    const [userRows] = await conn.query('SELECT user_id, email FROM users WHERE email LIKE ?', [`%@${SIM_EMAIL_DOMAIN}`]);
    const userId = new Map(userRows.map((r) => [r.email, r.user_id]));
    await conn.query('INSERT INTO access_credentials (user_id, credential_type, rfid_uid, label) VALUES ?', [USERS.map((u) => [userId.get(u.email), 'RFID_TAG', u.uid, 'Karta (symulacja)'])]);
    const [credRows] = await conn.query('SELECT credential_id, user_id FROM access_credentials WHERE user_id IN (?)', [[...userId.values()]]);
    const credOf = new Map(credRows.map((r) => [r.user_id, r.credential_id]));
    const userByKey = new Map(USERS.map((u) => [u.key, u]));
    counts.access_logs = await insertChunks(
        conn,
        'INSERT INTO access_logs (device_id, credential_id, user_id, user_name, auth_method, raw_identifier, zone, access_granted, denial_reason, recorded_at) VALUES ?',
        sim.accessLogs().map((l) => {
            const user = l.user ? userByKey.get(l.user) : null;
            const uid = user ? userId.get(user.email) : null;
            return [id('czytnik'), uid ? credOf.get(uid) : null, uid, user?.name ?? null, l.method, l.uid, l.zone, l.granted ? 1 : 0, l.reason, new Date(l.t)];
        })
    );
    counts.devices = Object.keys(DEVICES).length;
    counts.users = USERS.length;
    return counts;
}

module.exports = { writeSimulation, removeSimulated };
