'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { DB, store, bus, crisis } = deps;
const { Schemas, validate } = require('../../lib/security/validators');
const { E } = require('../../config/events');
const { uid, now, dmId, getUserByName, ensureSettings, pubUser, isMod } = require('../core/helpers');
const { authRequired } = require('../core/middleware');
const { limiter } = require('../core/limiters');

router.post('/api/dms/:username', authRequired, limiter('dm'), (req, res, next) => {
  try {
    if (crisis.isOn()) return res.status(503).json({ error: 'crisis_mode' });
    const t = getUserByName(req.params.username); if (!t) return res.status(404).json({ error: 'not_found' });
    if (DB.blocks[t.id]?.[req.user.id]) return res.status(403).json({ error: 'blocked_by_recipient' });
    const settings = ensureSettings(t.id);
    const isFollower = !!Object.values(DB.follows).find(f => f.followerId === t.id && f.followingId === req.user.id);
    if (!settings.dmFromStrangers && !isFollower && !isMod(req.user)) return res.status(403).json({ error: 'dm_disabled' });
    const data = validate(Schemas.dmCreate, req.body || {});
    const id = uid(); const did = dmId(req.user.id, t.id);
    const m = { id, did, fromId: req.user.id, toId: t.id, text: data.text, media: data.media || [], createdAt: now(), readAt: 0 };
    DB.dms[id] = m; DB.dmIndex[did] = (DB.dmIndex[did] || []).concat(id); store.save();
    bus.publish(E.DM_CREATED, { actor: { id: req.user.id, username: req.user.username }, target: { id: t.id, username: t.username }, data: { id, did, text: data.text, authorId: req.user.id, authorUsername: req.user.username } });
    bus.emitTo('dm:' + did, E.DM_CREATED, m);
    bus.emitTo('u:' + t.id, E.DM_CREATED, m);
    res.json(m);
  } catch (e) { next(e); }
});
router.get('/api/dms/:username', authRequired, (req, res) => { const t = getUserByName(req.params.username); if (!t) return res.status(404).json({ error: 'not_found' }); const did = dmId(req.user.id, t.id); res.json((DB.dmIndex[did] || []).map(id => DB.dms[id]).filter(Boolean)); });
router.get('/api/dms', authRequired, (req, res) => {
  const ids = new Set();
  for (const did of Object.keys(DB.dmIndex)) { const [a, b] = did.split(':'); if (a === req.user.id || b === req.user.id) ids.add(a === req.user.id ? b : a); }
  res.json([...ids].map(id => ({ user: pubUser(DB.users[id]), did: dmId(req.user.id, id) })));
});

module.exports = router;
