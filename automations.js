// ==========================================
// API: automatyzacje „Jeżeli → To” (tabela automations, silnik w lib/automations.js)
// ==========================================
const express = require('express');
const db = require('../db');
const automations = require('../lib/automations');
const { dbError } = require('../lib/http');

const router = express.Router();

async function findRule(id) {
    const [rows] = await db.query('SELECT * FROM automations WHERE automation_id = ?', [id]);
    return rows[0] ? automations.toRule(rows[0]) : null;
}

// Urządzenia wskazane w regule (warunek i akcja) muszą istnieć w tabeli devices.
async function missingDevices(data) {
    const ids = [...new Set([data.trigger_config.device_id, data.action_config.device_id].filter(Boolean))];
    if (!ids.length) return [];
    const [rows] = await db.query('SELECT device_id FROM devices WHERE device_id IN (?)', [ids]);
    const found = new Set(rows.map((r) => r.device_id));
    return ids.filter((id) => !found.has(id));
}

const ruleParams = (data) => [data.name, data.is_enabled ? 1 : 0, data.trigger_type, JSON.stringify(data.trigger_config), JSON.stringify(data.action_config)];

router.get('/automations', async (req, res) => {
    try {
        res.json(await automations.loadRules());
    } catch (error) {
        dbError(res, error, 'Błąd pobierania automatyzacji');
    }
});

router.post('/automations', async (req, res) => {
    const { errors, data } = automations.validateAutomation(req.body);
    if (errors.length) return res.status(400).json({ error: errors.join(' ') });
    try {
        const missing = await missingDevices(data);
        if (missing.length) return res.status(400).json({ error: `Nie ma urządzenia o device_id = ${missing.join(', ')}` });
        const [result] = await db.query(
            'INSERT INTO automations (name, is_enabled, trigger_type, trigger_config, action_config) VALUES (?, ?, ?, ?, ?)',
            ruleParams(data)
        );
        await automations.loadRules();
        res.status(201).json(await findRule(result.insertId));
    } catch (error) {
        dbError(res, error, 'Błąd dodawania automatyzacji');
    }
});

router.put('/automations/:id', async (req, res) => {
    try {
        const existing = await findRule(req.params.id);
        if (!existing) return res.status(404).json({ error: `Nie ma automatyzacji o id = ${req.params.id}` });
        const { errors, data } = automations.validateAutomation(req.body);
        if (errors.length) return res.status(400).json({ error: errors.join(' ') });
        const missing = await missingDevices(data);
        if (missing.length) return res.status(400).json({ error: `Nie ma urządzenia o device_id = ${missing.join(', ')}` });
        await db.query(
            'UPDATE automations SET name = ?, is_enabled = ?, trigger_type = ?, trigger_config = ?, action_config = ? WHERE automation_id = ?',
            [...ruleParams(data), existing.automation_id]
        );
        automations.forget(existing.automation_id);
        await automations.loadRules();
        res.json(await findRule(existing.automation_id));
    } catch (error) {
        dbError(res, error, 'Błąd zapisu automatyzacji');
    }
});

router.delete('/automations/:id', async (req, res) => {
    try {
        const [result] = await db.query('DELETE FROM automations WHERE automation_id = ?', [req.params.id]);
        if (!result.affectedRows) return res.status(404).json({ error: `Nie ma automatyzacji o id = ${req.params.id}` });
        automations.forget(req.params.id);
        await automations.loadRules();
        res.status(204).end();
    } catch (error) {
        dbError(res, error, 'Błąd usuwania automatyzacji');
    }
});

// „Uruchom teraz” – wykonanie akcji bez czekania na warunek (test z panelu).
router.post('/automations/:id/run', async (req, res) => {
    try {
        const rule = await findRule(req.params.id);
        if (!rule) return res.status(404).json({ error: `Nie ma automatyzacji o id = ${req.params.id}` });
        const result = await automations.runAction(rule, 'uruchomiona ręcznie z panelu');
        if (result.status === 'FAILED') {
            return res.status(503).json({ error: `Akcja zapisana, ale nie wysłana: ${result.error.message}`, command_id: result.commandId, topic: result.topic });
        }
        res.json({ success: true, command_id: result.commandId, topic: result.topic, message: `Wysłano do: ${result.device.friendly_name}` });
    } catch (error) {
        if (error.code === 'NO_TARGET') return res.status(409).json({ error: error.message });
        dbError(res, error, 'Błąd uruchamiania automatyzacji');
    }
});

module.exports = router;
