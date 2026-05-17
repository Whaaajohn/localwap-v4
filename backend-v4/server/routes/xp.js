'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { DB, store, xpEngine } = deps;
const { SCOPES, hasScope } = require('../../config/permissions');
const { getUserByName, isAdmin } = require('../core/helpers');
const { authRequired, modOrAdmin } = require('../core/middleware');

router.get('/api/xp/me', authRequired, (req, res) => res.json(xpEngine.get(req.user.id)));
router.get('/api/xp/:userId', authRequired, modOrAdmin, (req, res) => res.json(xpEngine.get(req.params.userId)));
router.post('/api/xp/award', authRequired, (req, res) => {
  if (!isAdmin(req.user) && !hasScope(req.actor, SCOPES.XP_AWARD)) return res.status(403).json({ error: 'scope_required' });
  const uid_ = String(req.body?.uid || ''); const action = String(req.body?.action || '');
  if (!uid_ || !action) return res.status(400).json({ error: 'missing' });
  const r = xpEngine.award(uid_, action, { multiplier: parseFloat(req.body?.multiplier || 1) });
  res.json({ ok: true, result: r });
});
router.post('/api/xp/booster/redeem', authRequired, (req, res) => { res.json(xpEngine.redeemBooster(req.user.id, parseFloat(req.body?.multiplier || 2), parseInt(req.body?.minutes || 30, 10))); });
router.post('/api/xp/streak/shield', authRequired, (req, res) => res.json(xpEngine.redeemShield(req.user.id)));
router.post('/api/xp/prestige', authRequired, (req, res, next) => { try { res.json(xpEngine.prestige(req.user.id)); } catch (e) { next(e); } });
router.get('/api/leaderboards/xp', (_req, res) => res.json(xpEngine.leaderboard('xp')));
router.get('/api/leaderboards/karma', (_req, res) => res.json(xpEngine.leaderboard('karma')));
router.get('/api/leaderboards/streak', (_req, res) => res.json(xpEngine.leaderboard('streak')));
router.get('/api/leaderboards/season', (_req, res) => res.json(xpEngine.leaderboard('season')));
router.post('/api/users/:name/karma', authRequired, (req, res) => { const t = getUserByName(req.params.name); if (!t) return res.status(404).json({ error: 'not_found' }); if (t.id === req.user.id) return res.status(400).json({ error: 'no_self_karma' }); const d = Math.max(-5, Math.min(5, parseInt(req.body?.delta || 1, 10))); res.json({ karma: xpEngine.bumpKarma(t.id, d) }); });
router.post('/api/users/me/title', authRequired, (req, res) => { DB.titles[req.user.id] = String(req.body?.title || '').slice(0, 40); store.save(); res.json({ title: DB.titles[req.user.id] }); });

module.exports = router;
