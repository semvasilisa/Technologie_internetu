// ==========================================
// API: analiza danych – agregaty historyczne (średnia / min / max, profil dobowo-tygodniowy)
// Logika i opis endpointów: lib/analytics.js; kontrakt: frontend/API_KONTRAKT.md (§3a).
// ==========================================
const db = require('../db');
const { createRouter } = require('../lib/analytics');

module.exports = createRouter(db);
