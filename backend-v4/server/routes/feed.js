'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { DB } = deps;
const { lower } = require('../core/helpers');
const { authRequired, authOptional } = require('../core/middleware');

router.get('/api/feed', authRequired, (req, res) => {
  const followingIds = new Set(Object.values(DB.follows).filter(f => f.followerId === req.user.id).map(f => f.followingId));
  followingIds.add(req.user.id);
  const items = Object.values(DB.posts).filter(p => !p.deletedAt && !p.communityId && !p.channelId && (p.visibility === 'public' || followingIds.has(p.authorId))).sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
  res.json(items);
});
router.get('/api/feed/explore', authOptional, (_req, res) => {
  res.json(Object.values(DB.posts).filter(p => !p.deletedAt && !p.communityId && !p.channelId && p.visibility === 'public').sort((a, b) => b.createdAt - a.createdAt).slice(0, 50));
});
router.get('/api/feed/hashtag/:tag', authOptional, (req, res) => {
  const t = lower(req.params.tag);
  res.json(Object.values(DB.posts).filter(p => !p.deletedAt && !p.communityId && !p.channelId && p.visibility === 'public' && (p.tags || []).map(lower).includes(t)).sort((a, b) => b.createdAt - a.createdAt).slice(0, 50));
});

module.exports = router;
