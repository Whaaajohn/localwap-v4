'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { DB } = deps;
const { lower, pubUser, getUserByName, isMod } = require('../core/helpers');
const { authOptional } = require('../core/middleware');
const { limiter } = require('../core/limiters');

router.get('/api/users/search', authOptional, limiter('search'), (req, res) => {
  const q = lower(req.query.q || '').trim(); if (!q) return res.json([]);
  const list = Object.values(DB.users).filter(u => !u.isBot || isMod(req.user));
  const prefix = list.filter(u => u.usernameLower.startsWith(q));
  const fuzzy = list.filter(u => !u.usernameLower.startsWith(q) && u.usernameLower.includes(q));
  res.json([...prefix, ...fuzzy].slice(0, 50).map(u => pubUser(u)));
});
router.get('/api/users/:name', authOptional, (req, res) => {
  const u = getUserByName(req.params.name); if (!u) return res.status(404).json({ error: 'not_found' });
  res.json(pubUser(u));
});
router.get('/api/users/:name/followers', authOptional, (req, res) => {
  const u = getUserByName(req.params.name); if (!u) return res.status(404).json({ error: 'not_found' });
  res.json(Object.values(DB.follows).filter(f => f.followingId === u.id).map(f => pubUser(DB.users[f.followerId])).filter(Boolean));
});
router.get('/api/users/:name/following', authOptional, (req, res) => {
  const u = getUserByName(req.params.name); if (!u) return res.status(404).json({ error: 'not_found' });
  res.json(Object.values(DB.follows).filter(f => f.followerId === u.id).map(f => pubUser(DB.users[f.followingId])).filter(Boolean));
});
router.get('/api/users/:name/badges', (req, res) => { const u = getUserByName(req.params.name); if (!u) return res.status(404).json({ error: 'not_found' }); res.json(u.badges || []); });

module.exports = router;
