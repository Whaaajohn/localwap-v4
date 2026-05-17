'use strict';
const crypto = require('crypto');
const router = require('express').Router();
const deps = require('../core/deps');
const { DB, store, bus, crisis } = deps;
const passwords = require('../../lib/security/passwords');
const { Schemas, validate } = require('../../lib/security/validators');
const { E } = require('../../config/events');
const { ROLES, SCOPES, BOT_DEFAULT_SCOPES, hasScope } = require('../../config/permissions');
const { uid, sha256, now, dmId, getUserByName, pubUser, isAdmin } = require('../core/helpers');
const { authRequired, adminBotKeyRequired, botScope } = require('../core/middleware');

router.post('/api/admin/bots/create', authRequired, adminBotKeyRequired, async (req, res, next) => {
  try {
    if (!isAdmin(req.user)) return res.status(403).json({ error: 'admin_only' });
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes.map(String) : (BOT_DEFAULT_SCOPES[username] || []);
    if (!username || !password) return res.status(400).json({ error: 'missing_fields' });
    if (DB.usersByName[username]) {
      const existing = DB.users[DB.usersByName[username]];
      existing.scopes = scopes; store.save();
      return res.status(409).json({ error: 'exists', user: pubUser(existing, true) });
    }
    const id = uid();
    const u = { id, username, usernameLower: username, passwordHash: await passwords.hash(password), role: username === 'adminbot' ? ROLES.ADMINBOT : (username === 'crisisbot' ? ROLES.CRISISBOT : ROLES.BOT), badges: ['bot'], scopes, createdAt: now(), isBot: true, verified: true, avatarUrl: null, bio: `bot:${username}` };
    DB.users[id] = u; DB.usersByName[username] = id;
    const raw = crypto.randomBytes(24).toString('hex');
    DB.botTokens[sha256(raw)] = { botId: id, scopes, createdAt: now() };
    store.save();
    res.json({ ok: true, user: pubUser(u, true), botToken: raw });
  } catch (e) { next(e); }
});
router.post('/api/bots', authRequired, async (req, res, next) => {
  try {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || crypto.randomBytes(10).toString('hex'));
    if (!username) return res.status(400).json({ error: 'missing_username' });
    if (DB.usersByName[username]) return res.status(409).json({ error: 'exists' });
    const id = uid();
    const u = { id, username, usernameLower: username, passwordHash: await passwords.hash(password), role: ROLES.BOT, badges: ['bot'], scopes: [SCOPES.READ], createdAt: now(), isBot: true, ownerId: req.user.id, verified: false, avatarUrl: null };
    DB.users[id] = u; DB.usersByName[username] = id;
    const raw = crypto.randomBytes(24).toString('hex');
    DB.botTokens[sha256(raw)] = { botId: id, scopes: u.scopes, createdAt: now() };
    DB.bots[id] = { id, ownerId: req.user.id, username }; store.save();
    res.json({ ok: true, bot: DB.bots[id], botToken: raw, password });
  } catch (e) { next(e); }
});
router.get('/api/bots', authRequired, (req, res) => res.json(Object.values(DB.bots).filter(b => b.ownerId === req.user.id || isAdmin(req.user))));
router.post('/api/bots/:id/regenerate', authRequired, (req, res) => {
  const b = DB.bots[req.params.id]; if (!b) return res.status(404).json({ error: 'not_found' });
  if (b.ownerId !== req.user.id && !isAdmin(req.user)) return res.status(403).json({ error: 'forbidden' });
  for (const [k, rec] of Object.entries(DB.botTokens)) if (rec.botId === b.id) delete DB.botTokens[k];
  const raw = crypto.randomBytes(24).toString('hex');
  DB.botTokens[sha256(raw)] = { botId: b.id, scopes: DB.users[b.id]?.scopes || [], createdAt: now() };
  store.save();
  res.json({ ok: true, botToken: raw });
});
router.post('/api/bot/dm/:username', authRequired, botScope(SCOPES.DM), (req, res, next) => {
  try {
    const t = getUserByName(req.params.username); if (!t) return res.status(404).json({ error: 'not_found' });
    const data = validate(Schemas.dmCreate, req.body || {});
    const id = uid(); const did = dmId(req.user.id, t.id);
    const m = { id, did, fromId: req.user.id, toId: t.id, text: data.text, media: [], createdAt: now(), readAt: 0, kind: 'bot' };
    DB.dms[id] = m; DB.dmIndex[did] = (DB.dmIndex[did] || []).concat(id); store.save();
    bus.publish(E.DM_CREATED, { actor: { id: req.user.id, username: req.user.username, isBot: true }, target: { id: t.id }, data: { id, did, text: data.text, kind: 'bot' } });
    bus.emitTo('u:' + t.id, E.DM_CREATED, m);
    res.json(m);
  } catch (e) { next(e); }
});
router.get('/api/bot/resolve/:id', authRequired, botScope(SCOPES.READ), (req, res) => { const u = DB.users[req.params.id]; if (!u) return res.status(404).json({ error: 'not_found' }); res.json(pubUser(u, true)); });
router.post('/api/bot/flag', authRequired, (req, res) => {
  if (!hasScope(req.actor, SCOPES.CONTENT_FLAG) && !hasScope(req.actor, SCOPES.USER_FLAG)) return res.status(403).json({ error: 'scope_required' });
  const { targetType, targetId, reason, score = 1, evidence = null, by = null } = req.body || {};
  if (!targetType || !targetId) return res.status(400).json({ error: 'missing_fields' });
  const sevScore = Math.max(1, Math.min(10, parseInt(score, 10) || 1));
  const event = targetType === 'user' ? E.USER_FLAGGED : E.CONTENT_FLAGGED;
  bus.publish(event, { actor: req.actor, target: { id: targetId }, data: { targetType, targetId, reason, score: sevScore, evidence, by: by || req.user.username } });
  bus.publish(E.BOT_FLAG, { actor: req.actor, target: { id: targetId }, data: { targetType, targetId, reason, score: sevScore, by: by || req.user.username } });
  crisis.noteSecuritySignal();
  res.json({ ok: true });
});

module.exports = router;
