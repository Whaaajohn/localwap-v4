'use strict';
const crypto = require('crypto');
const router = require('express').Router();
const deps = require('../core/deps');
const { CFG, DB, store, bus } = deps;
const passwords = require('../../lib/security/passwords');
const jwtLib = require('../../lib/security/jwt');
const { Schemas, validate } = require('../../lib/security/validators');
const { E } = require('../../config/events');
const { ROLES } = require('../../config/permissions');
const { uid, sha256, now, lower, pubUser, getUserByName, ensureSettings } = require('../core/helpers');
const { authRequired, bf } = require('../core/middleware');
const { limiter } = require('../core/limiters');

router.post('/api/auth/signup', limiter('signup'), async (req, res, next) => {
  try {
    if (deps.crisis.isOn()) return res.status(503).json({ error: 'crisis_mode' });
    const { username, password, email } = validate(Schemas.signup, req.body || {});
    if (!passwords.strong(password)) return res.status(400).json({ error: 'weak_password' });
    const lname = lower(username);
    if (DB.usersByName[lname]) return res.status(409).json({ error: 'username_taken' });
    const id = uid();
    const u = { id, username, usernameLower: lname, email: email || null, passwordHash: await passwords.hash(password), role: ROLES.USER, badges: [], scopes: [], createdAt: now(), bio: '', avatarUrl: null, isBot: false, private: false, verified: false };
    DB.users[id] = u; DB.usersByName[lname] = id; ensureSettings(id);
    store.save();
    bus.publish(E.USER_CREATED, { actor: { id, username, role: u.role }, data: { ip: req.ip } });
    return res.json({ ok: true, user: pubUser(u, true) });
  } catch (e) { next(e); }
});

router.post('/api/auth/login', limiter('auth'), async (req, res, next) => {
  try {
    const { username, password } = validate(Schemas.login, req.body || {});
    const lock = bf.check(lower(username), req.ip);
    if (lock.blocked) return res.status(429).json({ error: 'too_many_attempts', retryMs: lock.retryMs });
    const u = getUserByName(username);
    if (!u || DB.bannedUsers[u.id]) { bf.fail(lower(username), req.ip); return res.status(401).json({ error: 'invalid_credentials' }); }
    const ok = await passwords.compare(password, u.passwordHash);
    if (!ok) { bf.fail(lower(username), req.ip); return res.status(401).json({ error: 'invalid_credentials' }); }
    bf.succeed(lower(username), req.ip);
    const access = jwtLib.signAccess(u, CFG.jwtSecret, CFG.accessTtl);
    const { token: refresh, jti, family } = jwtLib.signRefresh(u, CFG.jwtRefreshSecret, CFG.refreshTtl);
    DB.sessions.refreshFamilies[family] = { userId: u.id, currentJti: jti, createdAt: now() };
    store.save();
    res.cookie('access', access, { httpOnly: true, sameSite: 'strict', secure: CFG.prod, domain: CFG.cookieDomain || undefined, maxAge: 15 * 60_000 });
    res.cookie('refresh', refresh, { httpOnly: true, sameSite: 'strict', secure: CFG.prod, domain: CFG.cookieDomain || undefined, maxAge: 30 * 24 * 60 * 60_000 });
    bus.publish(E.USER_LOGIN, { actor: { id: u.id, username: u.username, role: u.role }, data: { ip: req.ip } });
    let botToken = null;
    if (u.isBot) {
      const raw = crypto.randomBytes(24).toString('hex');
      DB.botTokens[sha256(raw)] = { botId: u.id, scopes: u.scopes || [], createdAt: now() }; store.save();
      botToken = raw;
    }
    return res.json({ ok: true, accessToken: access, refreshToken: refresh, user: pubUser(u, true), botToken });
  } catch (e) { next(e); }
});

router.post('/api/auth/refresh', limiter('auth'), (req, res, next) => {
  try {
    const tok = (req.body && req.body.refreshToken) || req.cookies?.refresh;
    if (!tok) return res.status(401).json({ error: 'no_refresh' });
    const p = jwtLib.verify(tok, CFG.jwtRefreshSecret);
    if (!p || p.t !== 'refresh') return res.status(401).json({ error: 'invalid_refresh' });
    const fam = DB.sessions.refreshFamilies[p.fam];
    if (!fam || fam.userId !== p.sub) { bus.publish(E.REFRESH_REUSE, { data: { family: p.fam } }); return res.status(401).json({ error: 'invalid_family' }); }
    if (fam.currentJti !== p.jti) {
      delete DB.sessions.refreshFamilies[p.fam];
      bus.publish(E.REFRESH_REUSE, { actor: { id: p.sub }, data: { family: p.fam } });
      store.save(); return res.status(401).json({ error: 'refresh_reuse_revoked' });
    }
    const u = DB.users[p.sub]; if (!u) return res.status(401).json({ error: 'no_user' });
    const access = jwtLib.signAccess(u, CFG.jwtSecret, CFG.accessTtl);
    const { token: refresh, jti } = jwtLib.signRefresh(u, CFG.jwtRefreshSecret, CFG.refreshTtl, p.fam);
    fam.currentJti = jti; store.save();
    res.cookie('access', access, { httpOnly: true, sameSite: 'strict', secure: CFG.prod, maxAge: 15 * 60_000 });
    res.cookie('refresh', refresh, { httpOnly: true, sameSite: 'strict', secure: CFG.prod, maxAge: 30 * 24 * 60 * 60_000 });
    bus.publish(E.SESSION_REFRESHED, { actor: { id: u.id } });
    return res.json({ ok: true, accessToken: access, refreshToken: refresh });
  } catch (e) { next(e); }
});

router.post('/api/auth/logout', authRequired, (req, res) => {
  const tok = req.cookies?.refresh;
  if (tok) { const p = jwtLib.verify(tok, CFG.jwtRefreshSecret); if (p?.fam) delete DB.sessions.refreshFamilies[p.fam]; }
  res.clearCookie('access'); res.clearCookie('refresh');
  bus.publish(E.USER_LOGOUT, { actor: { id: req.user.id } });
  store.save(); res.json({ ok: true });
});

router.get('/api/auth/me', authRequired, (req, res) => res.json(pubUser(req.user, true)));

module.exports = router;
