'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { DB, store, bus } = deps;
const { E } = require('../../config/events');
const { now, getUserByName } = require('../core/helpers');
const { authRequired } = require('../core/middleware');

router.post('/api/users/:name/block', authRequired, (req, res) => { const t = getUserByName(req.params.name); if (!t) return res.status(404).json({ error: 'not_found' }); DB.blocks[req.user.id] ||= {}; DB.blocks[req.user.id][t.id] = now(); store.save(); bus.publish(E.USER_BLOCKED, { actor: { id: req.user.id }, target: { id: t.id } }); res.json({ ok: true }); });
router.post('/api/users/:name/unblock', authRequired, (req, res) => { const t = getUserByName(req.params.name); if (!t) return res.status(404).json({ error: 'not_found' }); if (DB.blocks[req.user.id]) delete DB.blocks[req.user.id][t.id]; store.save(); res.json({ ok: true }); });
router.post('/api/users/:name/mute', authRequired, (req, res) => { const t = getUserByName(req.params.name); if (!t) return res.status(404).json({ error: 'not_found' }); DB.mutes[req.user.id] ||= {}; DB.mutes[req.user.id][t.id] = now(); store.save(); bus.publish(E.USER_MUTED, { actor: { id: req.user.id }, target: { id: t.id } }); res.json({ ok: true }); });
router.post('/api/users/:name/unmute', authRequired, (req, res) => { const t = getUserByName(req.params.name); if (!t) return res.status(404).json({ error: 'not_found' }); if (DB.mutes[req.user.id]) delete DB.mutes[req.user.id][t.id]; store.save(); res.json({ ok: true }); });

module.exports = router;
