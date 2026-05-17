'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { DB, store } = deps;
const { now, lower } = require('../core/helpers');
const { authRequired } = require('../core/middleware');

router.post('/api/hashtags/:tag/follow', authRequired, (req, res) => { DB.hashtagFollows[req.user.id] ||= {}; DB.hashtagFollows[req.user.id][lower(req.params.tag)] = now(); store.save(); res.json({ ok: true }); });
router.post('/api/hashtags/:tag/unfollow', authRequired, (req, res) => { if (DB.hashtagFollows[req.user.id]) delete DB.hashtagFollows[req.user.id][lower(req.params.tag)]; store.save(); res.json({ ok: true }); });
router.get('/api/hashtags/trending', (_req, res) => {
  const counts = {}; const since = now() - 24 * 60 * 60_000;
  for (const p of Object.values(DB.posts)) if (!p.deletedAt && p.createdAt >= since) for (const t of p.tags || []) counts[lower(t)] = (counts[lower(t)] || 0) + 1;
  res.json(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([tag, count]) => ({ tag, count })));
});

module.exports = router;
