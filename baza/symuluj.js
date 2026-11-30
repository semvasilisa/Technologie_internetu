// ==========================================
// Symulowane dane historyczne do bazy (zakładka „Analiza danych”, prezentacje bez sprzętu)
// Użycie:  npm run db:symuluj                      – pokazuje plan (nic nie zapisuje)
//          npm run db:symuluj -- --tak             – zapisuje 30 dni danych (co 5 min)
//          npm run db:symuluj -- --tak --dni 90 --krok 10 --usterki
//          npm run db:symuluj -- --tak --usun      – usuwa dane symulowane
// Dane symulowane mają adres IEEE SIM-… i e-mail @symulacja.local, więc nie mieszają się z prawdziwymi
// urządzeniami; ponowne uruchomienie najpierw je usuwa. Dane logowania z pliku .env (jak db:init).
// ==========================================
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mysql = require('mysql2/promise');
const { createSimulation, parseArgs, DEVICES, USERS, SIM_PREFIX } = require('../lib/symulacja');
const { writeSimulation, removeSimulated } = require('../lib/symulacjaDb');

const HELP = `Symulator danych: npm run db:symuluj -- [opcje]
  --tak          wykonaj zapis (bez tego tylko plan)
  --dni N        liczba dni historii, 1–365 (domyślnie 30)
  --krok M       odstęp pomiarów T/H i listwy w minutach, 1–60 (domyślnie 5)
  --ziarno N     ziarno generatora (te same dane przy tym samym ziarnie i dniu)
  --usterki      dodaj usterki czujników (85 °C z DS18B20, brak przepływu)
  --usun         usuń dane symulowane
  --pomoc        ta pomoc`;

(async () => {
    const { options, errors } = parseArgs(process.argv.slice(2));
    if (errors.length) {
        console.error(`[SYMULACJA] ${errors.join('\n[SYMULACJA] ')}\n\n${HELP}`);
        process.exit(1);
    }
    if (options.help) {
        console.log(HELP);
        return;
    }

    const database = process.env.DB_NAME || 'zigbee_smarthome';
    const host = process.env.DB_HOST || 'localhost';
    const conn = await mysql.createConnection({ host, user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', database });
    try {
        const [[existing]] = await conn.query('SELECT COUNT(*) AS n FROM devices WHERE ieee_address LIKE ?', [`${SIM_PREFIX}%`]);
        const [[real]] = await conn.query('SELECT COUNT(*) AS n FROM devices WHERE ieee_address NOT LIKE ?', [`${SIM_PREFIX}%`]);
        console.log(`[SYMULACJA] Baza: ${database}@${host} (urządzeń prawdziwych: ${real.n}, symulowanych: ${existing.n})`);

        if (options.remove) {
            if (!options.yes) {
                console.log('[SYMULACJA] Usunięto by dane symulowane. Dodaj --tak, żeby wykonać.');
                return;
            }
            const removed = await removeSimulated(conn);
            console.log(`[SYMULACJA] Usunięto: urządzeń ${removed.devices} (z pomiarami i wpisami), użytkowników ${removed.users}.`);
            return;
        }

        const sim = createSimulation(options);
        const plan = {
            devices: Object.keys(DEVICES).length,
            users: USERS.length,
            env_readings: ['env_sala', 'env_korytarz', 'env_serwerownia'].reduce((a, k) => a + sim.env(k).length, 0),
            energy_readings: sim.power().length,
            heat_meter_readings: sim.heat().length,
            binary_io_logs: sim.events().length,
            access_logs: sim.accessLogs().length,
        };
        console.log(`[SYMULACJA] Plan (${options.days} dni, krok ${options.stepMin} min, ziarno ${options.seed}${options.glitches ? ', z usterkami' : ''}):`, JSON.stringify(plan));
        if (!options.yes) {
            console.log('[SYMULACJA] Nic nie zapisano. Dodaj --tak, żeby wstawić dane (poprzednie dane symulowane zostaną zastąpione).');
            return;
        }
        const written = await writeSimulation(conn, sim);
        console.log('[SYMULACJA] Zapisano:', JSON.stringify(written));
        console.log('[SYMULACJA] Usunięcie: npm run db:symuluj -- --tak --usun');
    } finally {
        await conn.end();
    }
})().catch((error) => {
    console.error('[SYMULACJA] Błąd:', error.code || '', error.sqlMessage || error.message);
    process.exit(1);
});
