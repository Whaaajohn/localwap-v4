'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { DB, store, bus, crisis } = deps;
const { Schemas, validate } = require('../../lib/security/validators');
const { E } = require('../../config/events');
const { uid, now, isMod } = require('../core/helpers');
const { authRequired, modOrAdmin } = require('../core/middleware');
const { limiter } = require('../core/limiters');

router.post('/api/channels/:id/messages', authRequired, limiter('message'), (req, res, next) => {
  try {
    if (crisis.isOn()) return res.status(503).json({ error: 'crisis_mode' });
    const ch = DB.channels[req.params.id]; if (!ch) return res.status(404).json({ error: 'not_found' });
    if (ch.frozenUntil && ch.frozenUntil > now()) return res.status(423).json({ error: 'channel_frozen' });
    const data = validate(Schemas.msgCreate, req.body || {});
    const id = uid();
    const m = { id, channelId: ch.id, authorId: req.user.id, authorUsername: req.user.username, text: data.text, media: data.media, createdAt: now(), editedAt: 0, deletedAt: 0 };
    DB.messages[id] = m; store.save();
    bus.publish(E.MESSAGE_CREATED, { actor: { id: req.user.id, username: req.user.username }, target: { id }, data: { id, channelId: ch.id, authorId: req.user.id, authorUsername: req.user.username, text: data.text } });
    bus.emitTo('ch:' + ch.id, E.MESSAGE_CREATED, m);
    res.json(m);
  } catch (e) { next(e); }
});
router.get('/api/channels/:id/messages', authRequired, (req, res) => { res.json(Object.values(DB.messages).filter(m => m.channelId === req.params.id && !m.deletedAt).sort((a, b) => a.createdAt - b.createdAt).slice(-200)); });
router.patch('/api/messages/:id', authRequired, (req, res) => { const m = DB.messages[req.params.id]; if (!m || m.deletedAt) return res.status(404).json({ error: 'not_found' }); if (m.authorId !== req.user.id && !isMod(req.user)) return res.status(403).json({ error: 'forbidden' }); m.text = String(req.body?.text || m.text).slice(0, 4000); m.editedAt = now(); store.save(); bus.publish(E.MESSAGE_UPDATED, { actor: { id: req.user.id }, target: { id: m.id } }); bus.emitTo('ch:' + m.channelId, E.MESSAGE_UPDATED, m); res.json(m); });
router.delete('/api/messages/:id', authRequired, (req, res) => { const m = DB.messages[req.params.id]; if (!m || m.deletedAt) return res.status(404).json({ error: 'not_found' }); if (m.authorId !== req.user.id && !isMod(req.user)) return res.status(403).json({ error: 'forbidden' }); m.deletedAt = now(); store.save(); bus.publish(E.MESSAGE_DELETED, { actor: { id: req.user.id }, target: { id: m.id } }); bus.emitTo('ch:' + m.channelId, E.MESSAGE_DELETED, { id: m.id }); res.json({ ok: true }); });
router.post('/api/messages/:id/pin', authRequired, modOrAdmin, (req, res) => { const m = DB.messages[req.params.id]; if (!m) return res.status(404).json({ error: 'not_found' }); m.pinned = !m.pinned; store.save(); bus.publish(E.MESSAGE_PINNED, { actor: { id: req.user.id }, target: { id: m.id }, data: { pinned: !!m.pinned } }); res.json(m); });

module.exports = router;
