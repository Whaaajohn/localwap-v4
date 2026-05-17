'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { DB, store, bus } = deps;
const { Schemas, validate } = require('../../lib/security/validators');
const { E } = require('../../config/events');
const { uid, now } = require('../core/helpers');
const { authRequired, modOrAdmin } = require('../core/middleware');
const { limiter } = require('../core/limiters');

const REPORT_CATEGORIES = ['spam', 'harassment', 'hate', 'threat', 'self-harm', 'dox', 'nsfw', 'scam', 'phishing', 'impersonation', 'underage', 'violence', 'copyright', 'illegal', 'misinformation', 'other'];

router.get('/api/moderation/categories', (_req, res) => res.json(REPORT_CATEGORIES));
router.post('/api/moderation/report', authRequired, limiter('report'), (req, res, next) => {
  try {
    const data = validate(Schemas.reportCreate, req.body || {});
    const id = uid();
    const r = { id, by: req.user.id, byUsername: req.user.username, ...data, createdAt: now(), status: 'open' };
    DB.reports[id] = r; DB.moderationQueue[id] = r; store.save();
    bus.publish(E.REPORT_CREATED, { actor: { id: req.user.id, username: req.user.username }, target: { id: data.targetId }, data: { ...r } });
    bus.emitTo('role:mod', E.REPORT_CREATED, r);
    res.json({ ok: true, id });
  } catch (e) { next(e); }
});
router.get('/api/moderation/queue', authRequired, modOrAdmin, (_req, res) => res.json(Object.values(DB.moderationQueue)));
router.post('/api/moderation/queue/triage', authRequired, modOrAdmin, (req, res) => { const r = DB.moderationQueue[req.body?.id]; if (r) r.triagedAt = now(); store.save(); res.json({ ok: true }); });
router.post('/api/moderation/:id/resolve', authRequired, modOrAdmin, (req, res) => { const r = DB.reports[req.params.id]; if (!r) return res.status(404).json({ error: 'not_found' }); r.status = 'resolved'; r.resolvedBy = req.user.id; r.resolution = String(req.body?.resolution || '').slice(0, 500); delete DB.moderationQueue[r.id]; DB.modLog.push({ ts: now(), by: req.user.id, action: 'resolve', target: r.id }); store.save(); bus.publish(E.REPORT_RESOLVED, { actor: { id: req.user.id }, target: { id: r.id } }); res.json(r); });
router.get('/api/moderation/log', authRequired, modOrAdmin, (_req, res) => res.json(DB.modLog.slice(-500)));

router.post('/api/appeals', authRequired, (req, res, next) => { try { const data = validate(Schemas.appealCreate, req.body || {}); const id = uid(); const a = { id, by: req.user.id, byUsername: req.user.username, ...data, createdAt: now(), status: 'open' }; DB.appeals[id] = a; store.save(); bus.publish(E.APPEAL_CREATED, { actor: { id: req.user.id }, target: { id: data.targetId }, data: { ...a } }); res.json({ ok: true, id }); } catch (e) { next(e); } });
router.get('/api/appeals', authRequired, modOrAdmin, (_req, res) => res.json(Object.values(DB.appeals)));
router.post('/api/appeals/:id/resolve', authRequired, modOrAdmin, (req, res) => { const a = DB.appeals[req.params.id]; if (!a) return res.status(404).json({ error: 'not_found' }); a.status = String(req.body?.status || 'closed'); a.resolution = String(req.body?.resolution || '').slice(0, 500); a.resolvedBy = req.user.id; store.save(); bus.publish(E.APPEAL_RESOLVED, { actor: { id: req.user.id }, target: { id: a.id } }); res.json(a); });

module.exports = router;
