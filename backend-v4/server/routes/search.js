'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { DB, store } = deps;
const { Schemas, validate } = require('../../lib/security/validators');
const { uid, now, lower, pubUser } = require('../core/helpers');
const { authRequired, authOptional } = require('../core/middleware');
const { limiter } = require('../core/limiters');

router.get('/api/search', authOptional, limiter('search'), (req, res, next) => {
  try {
    const { q, kind } = validate(Schemas.searchQuery, { q: req.query.q, kind: req.query.kind });
    const ql = lower(q);
    const result = { users: [], posts: [], tags: [], communities: [], servers: [] };
    if (kind === 'user' || kind === 'all') result.users = Object.values(DB.users).filter(u => u.usernameLower.includes(ql)).slice(0, 20).map(u => pubUser(u));
    if (kind === 'post' || kind === 'all') result.posts = Object.values(DB.posts).filter(p => !p.deletedAt && (p.text || '').toLowerCase().includes(ql)).slice(0, 20);
    if (kind === 'tag' || kind === 'all') result.tags = Object.values(DB.posts).flatMap(p => p.tags || []).filter(t => String(t).toLowerCase().includes(ql)).slice(0, 20);
    if (kind === 'community' || kind === 'all') result.communities = Object.values(DB.communities).filter(c => String(c.name || '').toLowerCase().includes(ql)).slice(0, 20);
    if (kind === 'server' || kind === 'all') result.servers = Object.values(DB.servers).filter(s => String(s.name || '').toLowerCase().includes(ql)).slice(0, 20);
    if (req.user) { DB.searchHistory[req.user.id] = (DB.searchHistory[req.user.id] || []).slice(-49).concat([{ q, ts: now() }]); store.save(); }
    res.json(result);
  } catch (e) { next(e); }
});
router.get('/api/search/history', authRequired, (req, res) => res.json(DB.searchHistory[req.user.id] || []));
router.delete('/api/search/history', authRequired, (req, res) => { DB.searchHistory[req.user.id] = []; store.save(); res.json({ ok: true }); });
router.get('/api/search/saved', authRequired, (req, res) => res.json(DB.savedSearches[req.user.id] || []));
router.post('/api/search/saved', authRequired, (req, res) => { DB.savedSearches[req.user.id] ||= []; const item = { id: uid(), q: String(req.body?.q || '').slice(0, 120), createdAt: now() }; DB.savedSearches[req.user.id].push(item); store.save(); res.json(item); });
router.delete('/api/search/saved/:id', authRequired, (req, res) => { DB.savedSearches[req.user.id] = (DB.savedSearches[req.user.id] || []).filter(s => s.id !== req.params.id); store.save(); res.json({ ok: true }); });

module.exports = router;
