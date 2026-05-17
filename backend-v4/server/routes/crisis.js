'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { bus, crisis } = deps;
const { Schemas, validate } = require('../../lib/security/validators');
const { E } = require('../../config/events');
const { now } = require('../core/helpers');
const { authRequired, adminOnly } = require('../core/middleware');

router.get('/api/crisis/status', (_req, res) => res.json({ enabled: crisis.isOn(), state: crisis.state }));
router.post('/api/crisis/enable', authRequired, adminOnly, (req, res, next) => { try { const data = validate(Schemas.crisisToggle, req.body || {}); if (!data.enabled) return res.status(400).json({ error: 'must_be_enable' }); crisis.enable({ actor: req.actor, reason: data.reason, ttlMinutes: data.ttlMinutes || 0 }); res.json({ ok: true, state: crisis.state }); } catch (e) { next(e); } });
router.post('/api/crisis/disable', authRequired, adminOnly, (req, res, next) => { try { const data = validate(Schemas.crisisToggle, req.body || {}); if (data.enabled) return res.status(400).json({ error: 'must_be_disable' }); crisis.disable({ actor: req.actor, unlockKey: data.unlockKey }); res.json({ ok: true, state: crisis.state }); } catch (e) { next(e); } });
router.post('/api/crisis/broadcast', authRequired, adminOnly, (req, res) => { const text = String(req.body?.text || '').slice(0, 500); const level = String(req.body?.level || 'info'); bus.publish(E.EMERGENCY_BROADCAST, { actor: req.actor, data: { text, level } }); deps.io && deps.io.emit(E.SYSTEM_BROADCAST, { ts: now(), text, level }); res.json({ ok: true }); });

module.exports = router;
