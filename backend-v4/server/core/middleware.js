'use strict';
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const jwtLib = require('../../lib/security/jwt');
const { BruteForce } = require('../../lib/security/bruteforce');
const { ROLES, hasScope } = require('../../config/permissions');
const { sniff, classify } = require('../../lib/uploads');
const deps = require('./deps');
const { CFG, DB, store } = deps;
const { uid, now, sha256, isAdmin, isMod } = require('./helpers');

function readAccess(req) {
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) return h.slice(7);
  return req.cookies?.access || null;
}
function attachActor(req) {
  req.user = null; req.actor = null;
  const tok = readAccess(req);
  if (tok) {
    const p = jwtLib.verify(tok, CFG.jwtSecret);
    if (p && DB.users[p.sub]) {
      const u = DB.users[p.sub];
      if (DB.bannedUsers[u.id]) return;
      req.user = u;
      req.actor = { id: u.id, username: u.username, role: u.role || ROLES.USER, isBot: !!u.isBot, botName: u.isBot ? u.username : null, scopes: u.scopes || [] };
    }
  }
  const bt = req.headers['x-bot-token'];
  if (bt) {
    const rec = DB.botTokens[sha256(bt)];
    if (rec && DB.users[rec.botId]) {
      const u = DB.users[rec.botId]; req.user = u;
      req.actor = { id: u.id, username: u.username, role: ROLES.BOT, isBot: true, botName: u.username, scopes: rec.scopes || [] };
    }
  }
}

const attachActorMw = (req, res, next) => {
  try { attachActor(req); } catch (e) { deps.log.error('attachActor', e?.message); }
  next();
};
function authRequired(req, res, next) { if (!req.user) return res.status(401).json({ error: 'auth_required' }); next(); }
function authOptional(_req, _res, next) { next(); }
function adminOnly(req, res, next) { if (!isAdmin(req.user)) return res.status(403).json({ error: 'admin_only' }); next(); }
function modOrAdmin(req, res, next) { if (!isMod(req.user)) return res.status(403).json({ error: 'mod_only' }); next(); }
function botScope(scope) { return (req, res, next) => { if (!hasScope(req.actor, scope)) return res.status(403).json({ error: 'scope_required', scope }); next(); }; }
function adminBotKeyRequired(req, res, next) { if (req.headers['x-admin-bot-key'] !== CFG.adminBotKey) return res.status(403).json({ error: 'admin_bot_key_required' }); next(); }

const bf = new BruteForce({
  windowMs: 15 * 60_000,
  max: parseInt(process.env.BRUTEFORCE_MAX || '10', 10),
  lockoutMs: 30 * 60_000,
});

const memoryUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: CFG.maxUploadMb * 1024 * 1024 } });

function persistUpload(req, file, kindHint) {
  const sig = sniff(file.buffer.subarray(0, 16));
  if (!sig) { const e = new Error('Unsupported or invalid file type'); e.status = 415; throw e; }
  const limit = (sig.mime.startsWith('image/') ? CFG.maxImageMb : sig.mime.startsWith('video/') ? CFG.maxVideoMb : CFG.maxBannerMb) * 1024 * 1024;
  if (file.buffer.length > limit) { const e = new Error('File too large for type'); e.status = 413; throw e; }
  const id = uid();
  const name = `${id}.${sig.ext}`;
  const dest = path.join(CFG.uploadDir, name);
  fs.writeFileSync(dest, file.buffer);
  const meta = { id, mime: sig.mime, kind: classify(sig.mime), bytes: file.buffer.length, name, url: `/uploads/${name}`, ownerId: req.user.id, createdAt: now(), purpose: kindHint || 'media' };
  DB.uploads[id] = meta; store.save();
  return meta;
}

module.exports = { attachActorMw, authRequired, authOptional, adminOnly, modOrAdmin, botScope, adminBotKeyRequired, bf, memoryUpload, persistUpload };
