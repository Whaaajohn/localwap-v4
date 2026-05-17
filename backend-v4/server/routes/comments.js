'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { DB, store, bus, crisis } = deps;
const { Schemas, validate } = require('../../lib/security/validators');
const { E } = require('../../config/events');
const { uid, now, isMod } = require('../core/helpers');
const { authRequired, authOptional } = require('../core/middleware');
const { limiter } = require('../core/limiters');

router.post('/api/posts/:id/comments', authRequired, limiter('comment'), (req, res, next) => {
  try {
    if (crisis.isOn()) return res.status(503).json({ error: 'crisis_mode' });
    const p = DB.posts[req.params.id]; if (!p || p.deletedAt) return res.status(404).json({ error: 'not_found' });
    const data = validate(Schemas.commentCreate, req.body || {});
    const id = uid();
    const c = { id, postId: p.id, authorId: req.user.id, authorUsername: req.user.username, parentId: data.parentId || null, text: data.text, media: data.media || [], createdAt: now(), likes: {}, deletedAt: null };
    DB.comments[id] = c; store.save();
    bus.publish(E.COMMENT_CREATED, { actor: { id: req.user.id, username: req.user.username }, target: { id }, data: { id, postId: p.id, authorId: req.user.id, authorUsername: req.user.username, text: data.text } });
    bus.emitTo('post:' + p.id, E.COMMENT_CREATED, c);
    res.json(c);
  } catch (e) { next(e); }
});
router.get('/api/posts/:id/comments', authOptional, (req, res) => { res.json(Object.values(DB.comments).filter(c => c.postId === req.params.id && !c.deletedAt && !c.parentId)); });
router.get('/api/comments/:id/replies', authOptional, (req, res) => { res.json(Object.values(DB.comments).filter(c => c.parentId === req.params.id && !c.deletedAt)); });
router.patch('/api/comments/:id', authRequired, (req, res) => { const c = DB.comments[req.params.id]; if (!c || c.deletedAt) return res.status(404).json({ error: 'not_found' }); if (c.authorId !== req.user.id && !isMod(req.user)) return res.status(403).json({ error: 'forbidden' }); c.text = String(req.body?.text || c.text).slice(0, 2000); c.updatedAt = now(); store.save(); bus.publish(E.COMMENT_UPDATED, { actor: { id: req.user.id }, target: { id: c.id } }); res.json(c); });
router.delete('/api/comments/:id', authRequired, (req, res) => { const c = DB.comments[req.params.id]; if (!c || c.deletedAt) return res.status(404).json({ error: 'not_found' }); if (c.authorId !== req.user.id && !isMod(req.user)) return res.status(403).json({ error: 'forbidden' }); c.deletedAt = now(); store.save(); bus.publish(E.COMMENT_DELETED, { actor: { id: req.user.id }, target: { id: c.id } }); res.json({ ok: true }); });
router.post('/api/comments/:id/like', authRequired, (req, res) => { const c = DB.comments[req.params.id]; if (!c || c.deletedAt) return res.status(404).json({ error: 'not_found' }); c.likes[req.user.id] = now(); store.save(); bus.publish(E.COMMENT_LIKED, { actor: { id: req.user.id }, target: { id: c.id } }); res.json({ likes: Object.keys(c.likes).length }); });
router.post('/api/comments/:id/report', authRequired, limiter('report'), (req, res) => { const c = DB.comments[req.params.id]; if (!c) return res.status(404).json({ error: 'not_found' }); const id = uid(); DB.reports[id] = { id, by: req.user.id, byUsername: req.user.username, targetType: 'comment', targetId: c.id, category: String(req.body?.category || 'other').slice(0, 64), reason: String(req.body?.reason || '').slice(0, 500), createdAt: now(), status: 'open' }; store.save(); bus.publish(E.REPORT_CREATED, { actor: { id: req.user.id, username: req.user.username }, target: { id: c.id }, data: { ...DB.reports[id] } }); res.json({ ok: true, id }); });

module.exports = router;
