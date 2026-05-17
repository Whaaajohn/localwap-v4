'use strict';
const fs = require('fs');
const path = require('path');
const router = require('express').Router();
const deps = require('../core/deps');
const { CFG, DB, store, bus, crisis, audit } = deps;
const { Schemas, validate } = require('../../lib/security/validators');
const { E } = require('../../config/events');
const { ROLES, isPrivileged } = require('../../config/permissions');
const { uid, now, getUserByName, pubUser, isAdmin, isMod } = require('../core/helpers');
const { authRequired, adminOnly, modOrAdmin } = require('../core/middleware');

const ADMIN_ACTIONS = {};
function regAction(name, fn) { ADMIN_ACTIONS[name] = fn; }

function _modAct(actor, p, label, doFn) {
  const targetUser = p.targetType === 'user' ? DB.users[p.targetId] : null;
  const ctx = { rollback: null };
  doFn(targetUser, ctx);
  const id = uid();
  const entry = { id, ts: now(), by: actor.id, action: label, payload: p, rollbackable: !!ctx.rollback, _rollback: ctx.rollback };
  DB.adminActions.push(entry); store.save();
  bus.publish(E.MOD_ACTION_APPLIED, { actor, target: { id: p.targetId }, data: { id, action: label, payload: p } });
  return { ok: true, id };
}

regAction('mod.warn', (actor, p) => { return _modAct(actor, p, 'warn', () => { }); });
regAction('mod.mute', (actor, p) => _modAct(actor, p, 'mute', (target) => { DB.bannedUsers[target.id] = DB.bannedUsers[target.id]; if (target.id) { const until = now() + (parseInt(p.durationMinutes || 15, 10)) * 60_000; DB.mutes['__system__'] ||= {}; DB.mutes['__system__'][target.id] = until; bus.publish(E.USER_MUTED, { actor, target: { id: target.id }, data: { until } }); } }));
regAction('mod.quarantine', (actor, p) => _modAct(actor, p, 'quarantine', (target) => { if (target) { target.quarantinedUntil = now() + 24 * 60 * 60_000; bus.publish(E.USER_QUARANTINED, { actor, target: { id: target.id } }); } }));
regAction('mod.shadow', (actor, p) => _modAct(actor, p, 'shadow', (target) => { if (target) { target.shadowbanned = true; bus.publish(E.USER_SHADOWBANNED, { actor, target: { id: target.id } }); } }));
regAction('mod.ban', (actor, p) => _modAct(actor, p, 'ban', (target) => { if (target) { DB.bannedUsers[target.id] = { by: actor.id, ts: now(), reason: p.reason || '' }; } }));
regAction('content.delete', (actor, p) => _modAct(actor, p, 'content.delete', (_t, ctx) => {
  if (p.targetType === 'post') { const x = DB.posts[p.targetId]; if (x) { x.deletedAt = now(); ctx.rollback = () => { x.deletedAt = 0; store.save(); }; } }
  if (p.targetType === 'comment') { const x = DB.comments[p.targetId]; if (x) { x.deletedAt = now(); ctx.rollback = () => { x.deletedAt = 0; store.save(); }; } }
  if (p.targetType === 'message') { const x = DB.messages[p.targetId]; if (x) { x.deletedAt = now(); ctx.rollback = () => { x.deletedAt = 0; store.save(); }; } }
}));
regAction('user.verify', (actor, p) => _modAct(actor, p, 'user.verify', (target) => { if (target && !target.verified) { target.verified = true; target.badges = Array.from(new Set([...(target.badges || []), 'verified'])); bus.publish(E.USER_VERIFIED, { actor, target: { id: target.id } }); } }));
regAction('server.lockdown', (actor, p) => { DB.lockdownLog.push({ ts: now(), by: actor.id, reason: p.reason || '', durationMinutes: p.durationMinutes || 0 }); bus.publish(E.SERVER_LOCKDOWN, { actor, data: { reason: p.reason || '', durationMinutes: p.durationMinutes || 0 } }); store.save(); return { ok: true }; });
regAction('server.broadcast', (actor, p) => { const text = String(p.text || '').slice(0, 500); const ev = bus.publish(E.SYSTEM_BROADCAST, { actor, data: { text, level: p.level || 'info' } }); deps.io && deps.io.emit(E.SYSTEM_BROADCAST, { ts: now(), text, level: p.level || 'info' }); return { ok: true, evtId: ev?.id }; });
regAction('crisis.enable', (actor, p) => { crisis.enable({ actor, reason: p.reason || '', ttlMinutes: p.ttlMinutes || 0 }); return { ok: true, state: crisis.state }; });
regAction('crisis.disable', (actor, p) => { crisis.disable({ actor, unlockKey: p.unlockKey || CFG.crisisUnlockKey }); return { ok: true, state: crisis.state }; });
regAction('admin.tighten', (_actor, _p) => { return { ok: true }; });
regAction('rollback', (actor, p) => { const a = DB.adminActions.find(x => x.id === p.id); if (!a || !a.rollbackable) return { ok: false, error: 'not_rollbackable' }; try { if (typeof a._rollback === 'function') a._rollback(); a.rolledBackAt = now(); a.rolledBackBy = actor.id; store.save(); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; } });

router.get('/api/admin/actions', authRequired, modOrAdmin, (req, res) => res.json(DB.adminActions.slice(-200).map(({ _rollback, ...rest }) => rest)));
router.post('/api/admin/do', authRequired, (req, res, next) => {
  try {
    if (!isMod(req.user) && !isPrivileged(req.actor) && req.headers['x-admin-bot-key'] !== CFG.adminBotKey) return res.status(403).json({ error: 'forbidden' });
    const { name, payload } = validate(Schemas.modAction, req.body || {});
    const fn = ADMIN_ACTIONS[name]; if (!fn) return res.status(404).json({ error: 'unknown_action' });
    const result = fn(req.actor, payload || {});
    bus.publish(E.MOD_ACTION_REQUESTED, { actor: req.actor, data: { name, payload } });
    audit.write({ kind: 'admin.action', actor: req.actor.id, name, payload, result });
    res.json(result);
  } catch (e) { next(e); }
});
router.post('/api/admin/broadcast', authRequired, modOrAdmin, (req, res) => { const text = String(req.body?.text || '').slice(0, 500); const level = String(req.body?.level || 'info'); bus.publish(E.SYSTEM_BROADCAST, { actor: req.actor, data: { text, level } }); deps.io && deps.io.emit(E.SYSTEM_BROADCAST, { ts: now(), text, level }); res.json({ ok: true }); });
router.post('/api/admin/notify-mods', authRequired, (req, res) => { if (!isMod(req.user) && req.headers['x-admin-bot-key'] !== CFG.adminBotKey) return res.status(403).json({ error: 'forbidden' }); deps.io && deps.io.to('role:mod').emit(E.SYSTEM_NOTIFICATION, { ts: now(), payload: req.body || {} }); res.json({ ok: true }); });
router.post('/api/admin/users/:name/grant-mod', authRequired, adminOnly, (req, res) => { const u = getUserByName(req.params.name); if (!u) return res.status(404).json({ error: 'not_found' }); u.role = ROLES.MOD; u.badges = Array.from(new Set([...(u.badges || []), 'mod'])); store.save(); res.json(pubUser(u, true)); });
router.post('/api/admin/users/:name/revoke-mod', authRequired, adminOnly, (req, res) => { const u = getUserByName(req.params.name); if (!u) return res.status(404).json({ error: 'not_found' }); u.role = ROLES.USER; u.badges = (u.badges || []).filter(b => b !== 'mod'); store.save(); res.json(pubUser(u, true)); });
router.get('/api/admin/user-by-id/:id', authRequired, (req, res) => { if (!isMod(req.user) && req.headers['x-admin-bot-key'] !== CFG.adminBotKey) return res.status(403).json({ error: 'forbidden' }); const u = DB.users[req.params.id]; if (!u) return res.status(404).json({ error: 'not_found' }); res.json(pubUser(u, true)); });
router.get('/api/admin/metrics', authRequired, modOrAdmin, (_req, res) => res.json({ events: bus.metrics, users: Object.keys(DB.users).length, posts: Object.keys(DB.posts).length, messages: Object.keys(DB.messages).length, dms: Object.keys(DB.dms).length, reports: Object.keys(DB.reports).length, crisis: crisis.isOn() }));
router.get('/api/audit/recent', authRequired, modOrAdmin, (_req, res) => { try { const dir = CFG.logDir; const files = fs.readdirSync(dir).filter(f => f.startsWith('audit-')).sort().slice(-2); const out = []; for (const f of files) { const lines = fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n').slice(-200); for (const l of lines) { try { out.push(JSON.parse(l)); } catch { } } } res.json(out.slice(-500)); } catch (e) { res.json([]); } });

module.exports = router;
module.exports.ADMIN_ACTIONS = ADMIN_ACTIONS;
