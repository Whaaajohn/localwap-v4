'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { DB, store } = deps;
const { authRequired } = require('../core/middleware');

router.get('/api/notifications', authRequired, (req, res) => res.json(DB.notifications[req.user.id] || []));
router.post('/api/notifications/read', authRequired, (req, res) => { for (const n of (DB.notifications[req.user.id] || [])) n.read = true; store.save(); res.json({ ok: true }); });
router.delete('/api/notifications', authRequired, (req, res) => { DB.notifications[req.user.id] = []; store.save(); res.json({ ok: true }); });
router.delete('/api/notifications/:id', authRequired, (req, res) => { DB.notifications[req.user.id] = (DB.notifications[req.user.id] || []).filter(n => n.id !== req.params.id); store.save(); res.json({ ok: true }); });

module.exports = router;
