'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { DB, store, bus, crisis } = deps;
const { Schemas, validate } = require('../../lib/security/validators');
const { E } = require('../../config/events');
const { uid, now, isMod } = require('../core/helpers');
const { authRequired, authOptional } = require('../core/middleware');
const { limiter } = require('../core/limiters');

router.post('/api/posts', authRequired, limiter('post'), (req, res, next) => {
  try {
    if (crisis.isOn()) return res.status(503).json({ error: 'crisis_mode' });
    const data = validate(Schemas.postCreate, req.body || {});
    const id = uid();
    const post = { id, authorId: req.user.id, authorUsername: req.user.username, ...data, createdAt: now(), reactions: {}, deletedAt: null };
    DB.posts[id] = post; store.save();
    bus.publish(E.POST_CREATED, { actor: { id: req.user.id, username: req.user.username }, target: { id }, data: { id, authorId: req.user.id, authorUsername: req.user.username, text: data.text, communityId: data.communityId, channelId: data.channelId, visibility: data.visibility } });
    if (post.communityId) bus.emitTo('community:' + post.communityId, E.POST_CREATED, post);
    else if (post.channelId) bus.emitTo('ch:' + post.channelId, E.POST_CREATED, post);
    else if (post.visibility === 'public') bus.emitTo('public', E.POST_CREATED, post);
    res.json(post);
  } catch (e) { next(e); }
});
router.get('/api/posts/:id', authOptional, (req, res) => { const p = DB.posts[req.params.id]; if (!p || p.deletedAt) return res.status(404).json({ error: 'not_found' }); res.json(p); });
router.patch('/api/posts/:id', authRequired, (req, res) => { const p = DB.posts[req.params.id]; if (!p || p.deletedAt) return res.status(404).json({ error: 'not_found' }); if (p.authorId !== req.user.id && !isMod(req.user)) return res.status(403).json({ error: 'forbidden' }); Object.assign(p, req.body || {}, { authorId: p.authorId, id: p.id }); p.updatedAt = now(); store.save(); bus.publish(E.POST_UPDATED, { actor: { id: req.user.id }, target: { id: p.id } }); res.json(p); });
router.delete('/api/posts/:id', authRequired, (req, res) => { const p = DB.posts[req.params.id]; if (!p || p.deletedAt) return res.status(404).json({ error: 'not_found' }); if (p.authorId !== req.user.id && !isMod(req.user)) return res.status(403).json({ error: 'forbidden' }); p.deletedAt = now(); store.save(); bus.publish(E.POST_DELETED, { actor: { id: req.user.id }, target: { id: p.id } }); res.json({ ok: true }); });

router.post('/api/posts/:id/react', authRequired, limiter('reaction'), (req, res, next) => {
  try {
    const p = DB.posts[req.params.id]; if (!p || p.deletedAt) return res.status(404).json({ error: 'not_found' });
    const { kind } = validate(Schemas.reactionCreate, req.body || {});
    p.reactions = p.reactions || {};
    p.reactions[kind] = p.reactions[kind] || {};
    p.reactions[kind][req.user.id] = now();
    store.save();
    const counts = Object.fromEntries(Object.entries(p.reactions).map(([k, v]) => [k, Object.keys(v).length]));
    bus.publish(E.POST_REACTED, { actor: { id: req.user.id }, target: { id: p.id }, data: { id: p.id, postId: p.id, authorId: req.user.id, kind, counts } });
    res.json({ ok: true, counts });
  } catch (e) { next(e); }
});
router.get('/api/posts/:id/reactions', (req, res) => { const p = DB.posts[req.params.id]; if (!p) return res.status(404).json({ error: 'not_found' }); const counts = Object.fromEntries(Object.entries(p.reactions || {}).map(([k, v]) => [k, Object.keys(v).length])); res.json(counts); });

module.exports = router;
