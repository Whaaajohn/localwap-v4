'use strict';
require('dotenv').config();

/* -------------------------------------------------------------------------
 * Imports
 * -----------------------------------------------------------------------*/
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { Server: IOServer } = require('socket.io');

const log = require('./lib/logger');
const { Store } = require('./lib/store');
const { Audit } = require('./lib/audit');
const { EventBus } = require('./lib/eventBus');
const { CrisisMode } = require('./lib/crisisMode');
const { XPEngine } = require('./lib/xpEngine');
const { sniff, safeName, ensureDir, classify } = require('./lib/uploads');
const envCheck = require('./lib/security/envCheck');
const passwords = require('./lib/security/passwords');
const jwtLib = require('./lib/security/jwt');
const { Schemas, validate, z } = require('./lib/security/validators');
const { BruteForce } = require('./lib/security/bruteforce');
const patterns = require('./lib/security/patterns');
const { E } = require('./config/events');
const { ROLES, SCOPES, BOT_DEFAULT_SCOPES, hasScope, isPrivileged } = require('./config/permissions');
const RL = require('./config/ratelimits');


const limiterCaches = {
  normal: {},
  crisis: {}
};

function buildLimiter(name, def) {
  return rateLimit({
    windowMs: def.windowMs,
    max: def.max,
    standardHeaders: true,
    legacyHeaders: false,

    keyGenerator: (req) => (
      req.user?.id || req.ip
    ),

    handler: (req, res) => {
      res.status(429).json({
        error: 'rate_limited',
        name
      });
    }
  });
}

for (const [name, def] of Object.entries(RL.NORMAL)) {
  limiterCaches.normal[name] = buildLimiter(name, def);
}

for (const [name, def] of Object.entries(RL.CRISIS)) {
  limiterCaches.crisis[name] = buildLimiter(name, def);
}

/* -------------------------------------------------------------------------
 * Env validation (refuse to start with insecure defaults)
 * -----------------------------------------------------------------------*/
const envErrors = envCheck.check();
if (envErrors.length){
  console.error('FATAL: insecure / missing env values:');
  for (const e of envErrors) console.error('  - ' + e);
  console.error('Edit your .env (see .env.example) and try again.');
  process.exit(1);
}

const CFG = Object.freeze({
  port: parseInt(process.env.PORT||'4000',10),
  host: process.env.HOST || '0.0.0.0',
  jwtSecret: process.env.JWT_SECRET,
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET,
  accessTtl: process.env.JWT_ACCESS_TTL || '15m',
  refreshTtl: process.env.JWT_REFRESH_TTL || '30d',
  dataDir: path.resolve(process.env.DATA_DIR || './data'),
  uploadDir: path.resolve(process.env.UPLOAD_DIR || './uploads'),
  logDir: path.resolve(process.env.LOG_DIR || './logs'),
  maxUploadMb: parseInt(process.env.MAX_UPLOAD_MB||'100',10),
  maxImageMb: parseInt(process.env.MAX_IMAGE_MB||'25',10),
  maxVideoMb: parseInt(process.env.MAX_VIDEO_MB||'100',10),
  maxBannerMb: parseInt(process.env.MAX_BANNER_MB||'15',10),
  adminUser: (process.env.ADMIN_USER||'admin').toLowerCase(),
  adminPass: process.env.ADMIN_PASS,
  adminBotKey: process.env.ADMIN_BOT_KEY,
  botTokenSecret: process.env.BOT_TOKEN_SECRET,
  crisisUnlockKey: process.env.CRISIS_UNLOCK_KEY,
  cookieDomain: process.env.COOKIE_DOMAIN || '',
  corsOrigins: (process.env.CORS_ORIGINS||'http://localhost:3000,http://localhost:5173,http://localhost:8080').split(',').map(s=>s.trim()).filter(Boolean),
  prod: process.env.NODE_ENV === 'production',
  verifyFollowerThreshold: parseInt(process.env.VERIFY_FOLLOWER_THRESHOLD||'1000',10),
});

ensureDir(CFG.dataDir); ensureDir(CFG.uploadDir); ensureDir(CFG.logDir);

/* -------------------------------------------------------------------------
 * Storage
 * -----------------------------------------------------------------------*/
const store = new Store(CFG.dataDir);
const DB = store.ensure({
  users:{}, usersByName:{}, posts:{}, comments:{}, drafts:{}, scheduled:{},
  reactions:{}, follows:{}, followRequests:{}, blocks:{}, mutes:{},
  servers:{}, channels:{}, communities:{}, invites:{}, webhooks:{},
  messages:{}, dms:{}, dmIndex:{}, notifications:{}, settings:{},
  reports:{}, moderationQueue:{}, modLog:[], appeals:{},
  bots:{}, botTokens:{}, sessions:{ refreshFamilies:{}, revoked:{} },
  searchHistory:{}, savedSearches:{}, hashtagFollows:{},
  serverSettings:{}, communitySettings:{},
  badges:{}, karma:{}, titles:{},
  crisis:{ enabled:false }, lockdownLog:[], adminActions:[],
  bannedIps:{}, bannedUsers:{},
  uploads:{}, /* id -> meta */
  invitesAccepted:{},
});

const audit = new Audit(CFG.logDir);
const bus = new EventBus({ logger: log, audit: (e) => audit.write({ kind:'event', evt:e }) });

/* -------------------------------------------------------------------------
 * Helpers (DB ops, identity, formatting)
 * -----------------------------------------------------------------------*/
const uid = () => crypto.randomBytes(8).toString('hex');
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const now = () => Date.now();
const lower = (s) => String(s||'').toLowerCase();

function pubUser(u, includePrivate=false){
  if (!u) return null;
  const o = {
    id: u.id, username: u.username, usernameLower: u.usernameLower, createdAt: u.createdAt,
    avatarUrl: u.avatarUrl, bio: u.bio, badges: u.badges||[], isBot: !!u.isBot,
    private: !!u.private, verified: !!u.verified,
    followersCount: Object.values(DB.follows).filter(f=>f.followingId===u.id).length,
    followingCount: Object.values(DB.follows).filter(f=>f.followerId===u.id).length,
  };
  if (includePrivate) { o.email = u.email||null; o.role = u.role; o.scopes = u.scopes||[]; }
  return o;
}
function getUserByName(name){ const id = DB.usersByName[lower(name)]; return id ? DB.users[id] : null; }
function isAdmin(u){ return !!u && u.role === ROLES.ADMIN; }
function isMod(u){ return !!u && (u.role === ROLES.ADMIN || u.role === ROLES.MOD); }

function ensureSettings(uid){
  if (!DB.settings[uid]) DB.settings[uid] = {
    privacy:'public', dmFromStrangers:true, mentionRateLimit:true, allowFollowRequests:true,
    notifications:{ mentions:true, follows:true, dms:true, reactions:true, replies:true, system:true },
    theme:'system', language:'en', timezone:'UTC', nsfw:false,
    autoplay:true, sounds:true, accessibility:{ reducedMotion:false, highContrast:false },
    digest:'weekly', email:{ marketing:false, security:true, summaries:true },
  };
  return DB.settings[uid];
}

/* -------------------------------------------------------------------------
 * Bootstrap admin & adminbot accounts
 * -----------------------------------------------------------------------*/
async function bootstrapAccounts(){
  if (!getUserByName(CFG.adminUser)) {
    const id = uid();
    const u = {
      id, username: CFG.adminUser, usernameLower: CFG.adminUser,
      passwordHash: await passwords.hash(CFG.adminPass),
      role: ROLES.ADMIN, badges:['admin'], scopes:['*'], createdAt: now(),
      isBot:false, verified:true, avatarUrl:null, bio:'system admin',
    };
    DB.users[id] = u; DB.usersByName[u.usernameLower] = id; ensureSettings(id);
    log.info('bootstrapped admin user', u.username);
  }
  /* adminbot user account is created on demand by /api/admin/bots/create */
  store.save();
}

/* -------------------------------------------------------------------------
 * Express app & middleware
 * -----------------------------------------------------------------------*/
const app = express();
const server = http.createServer(app);

app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: process.env.CSP_ENABLE === 'false' ? false : {
    useDefaults: true,
    directives: {
      "default-src": ["'self'"],
      "img-src": ["'self'", 'data:', 'blob:'],
      "media-src": ["'self'", 'blob:'],
      "script-src": ["'self'"],
      "style-src": ["'self'","'unsafe-inline'"],
      "connect-src": ["'self'", 'ws:', 'wss:'].concat(CFG.corsOrigins),
      "frame-ancestors": ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  hsts: CFG.prod ? { maxAge: 15552000, includeSubDomains:true } : false,
}));

app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    if (CFG.corsOrigins.includes(origin) || CFG.corsOrigins.includes('*')) return cb(null, true);
    return cb(new Error('CORS blocked: '+origin), false);
  },
  credentials: true,
}));
app.use(express.json({ limit: CFG.maxUploadMb + 'mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());
app.use('/uploads', express.static(CFG.uploadDir, { maxAge: '7d', dotfiles: 'deny', index: false }));

/* request id + actor extraction */
app.use((req,res,next) => {
  req.rid = crypto.randomBytes(6).toString('hex');
  res.setHeader('X-Request-Id', req.rid);
  next();
});

/* -------------------------------------------------------------------------
 * Auth middleware (JWT access token, refresh tokens via cookie or body)
 * -----------------------------------------------------------------------*/
function readAccess(req){
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) return h.slice(7);
  return req.cookies?.access || null;
}
function attachActor(req){
  req.user = null; req.actor = null;
  const tok = readAccess(req);
  if (tok) {
    const p = jwtLib.verify(tok, CFG.jwtSecret);
    if (p && DB.users[p.sub]) {
      const u = DB.users[p.sub];
      if (DB.bannedUsers[u.id]) return; /* banned */
      req.user = u;
      req.actor = { id:u.id, username:u.username, role: u.role || ROLES.USER, isBot:!!u.isBot, botName: u.isBot ? u.username : null, scopes: u.scopes || [] };
    }
  }
  /* bot scoped token (for bot HTTP calls) */
  const bt = req.headers['x-bot-token'];
  if (bt) {
    const rec = DB.botTokens[sha256(bt)];
    if (rec && DB.users[rec.botId]) {
      const u = DB.users[rec.botId]; req.user = u;
      req.actor = { id:u.id, username:u.username, role: ROLES.BOT, isBot:true, botName:u.username, scopes: rec.scopes||[] };
    }
  }
}
app.use((req,res,next)=>{ try { attachActor(req); } catch (e) { log.error('attachActor', e?.message); } next(); });

function authRequired(req,res,next){ if (!req.user) return res.status(401).json({ error:'auth_required' }); next(); }
function authOptional(_req,_res,next){ next(); }
function adminOnly(req,res,next){ if (!isAdmin(req.user)) return res.status(403).json({ error:'admin_only' }); next(); }
function modOrAdmin(req,res,next){ if (!isMod(req.user)) return res.status(403).json({ error:'mod_only' }); next(); }
function botScope(scope){ return (req,res,next) => { if (!hasScope(req.actor, scope)) return res.status(403).json({ error:'scope_required', scope }); next(); }; }
function adminBotKeyRequired(req,res,next){ if (req.headers['x-admin-bot-key'] !== CFG.adminBotKey) return res.status(403).json({ error:'admin_bot_key_required' }); next(); }

/* -------------------------------------------------------------------------
 * Crisis Mode
 * -----------------------------------------------------------------------*/
const crisis = new CrisisMode({ store, bus, audit: (e) => audit.write({ kind:'crisis', ...e }), logger: log });
app.use(crisis.middleware());

/* -------------------------------------------------------------------------
 * Rate limits — per route + crisis profile
 * -----------------------------------------------------------------------*/
function limiter(name) {
  return (req, res, next) => {
    const cache = crisis.isOn()
      ? limiterCaches.crisis
      : limiterCaches.normal;

    const mw = cache[name] || cache.global;

    return mw(req, res, next);
  };
}

app.use(limiter('global'));

const bf = new BruteForce({
  windowMs: 15 * 60_000,
  max: parseInt(process.env.BRUTEFORCE_MAX || '10', 10),
  lockoutMs: 30 * 60_000
});
/* -------------------------------------------------------------------------
 * Uploads — multer with magic-byte sniffing
 * -----------------------------------------------------------------------*/
const memoryUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: CFG.maxUploadMb*1024*1024 } });

function persistUpload(req, file, kindHint){
  const sig = sniff(file.buffer.subarray(0, 16));
  if (!sig) { const e = new Error('Unsupported or invalid file type'); e.status = 415; throw e; }
  const limit = (sig.mime.startsWith('image/') ? CFG.maxImageMb : sig.mime.startsWith('video/') ? CFG.maxVideoMb : CFG.maxBannerMb) * 1024 * 1024;
  if (file.buffer.length > limit) { const e = new Error('File too large for type'); e.status = 413; throw e; }
  const id = uid();
  const name = `${id}.${sig.ext}`;
  const dest = path.join(CFG.uploadDir, name);
  fs.writeFileSync(dest, file.buffer);
  const meta = { id, mime:sig.mime, kind: classify(sig.mime), bytes:file.buffer.length, name, url:`/uploads/${name}`, ownerId: req.user.id, createdAt: now(), purpose: kindHint||'media' };
  DB.uploads[id] = meta; store.save();
  return meta;
}

/* =========================================================================
 * ROUTES
 * =======================================================================*/

/* --- meta --- */
app.get('/', (_req,res)=> res.type('text').send('social-backend v4 running. See /api/health'));
app.get('/api/health', (_req,res)=> res.json({ ok:true, version:4, crisis: crisis.isOn(), uptime: process.uptime(), users: Object.keys(DB.users).length }));
app.get('/api/version', (_req,res)=> res.json({ version:4, name:'social-backend' }));

/* --- auth --- */
app.post('/api/auth/signup', limiter('signup'), async (req,res,next)=>{
  try {
    if (crisis.isOn()) return res.status(503).json({ error:'crisis_mode' });
    const { username, password, email } = validate(Schemas.signup, req.body||{});
    if (!passwords.strong(password)) return res.status(400).json({ error:'weak_password' });
    const lname = lower(username);
    if (DB.usersByName[lname]) return res.status(409).json({ error:'username_taken' });
    const id = uid();
    const u = { id, username, usernameLower:lname, email:email||null, passwordHash: await passwords.hash(password), role: ROLES.USER, badges:[], scopes:[], createdAt: now(), bio:'', avatarUrl:null, isBot:false, private:false, verified:false };
    DB.users[id] = u; DB.usersByName[lname] = id; ensureSettings(id);
    store.save();
    bus.publish(E.USER_CREATED, { actor:{ id, username, role:u.role }, data:{ ip:req.ip } });
    return res.json({ ok:true, user: pubUser(u, true) });
  } catch (e) { next(e); }
});
app.post('/api/auth/login', limiter('auth'), async (req,res,next)=>{
  try {
    const { username, password } = validate(Schemas.login, req.body||{});
    const lock = bf.check(lower(username), req.ip);
    if (lock.blocked) return res.status(429).json({ error:'too_many_attempts', retryMs:lock.retryMs });
    const u = getUserByName(username);
    if (!u || DB.bannedUsers[u.id]) { bf.fail(lower(username), req.ip); return res.status(401).json({ error:'invalid_credentials' }); }
    const ok = await passwords.compare(password, u.passwordHash);
    if (!ok) { bf.fail(lower(username), req.ip); return res.status(401).json({ error:'invalid_credentials' }); }
    bf.succeed(lower(username), req.ip);
    const access = jwtLib.signAccess(u, CFG.jwtSecret, CFG.accessTtl);
    const { token: refresh, jti, family } = jwtLib.signRefresh(u, CFG.jwtRefreshSecret, CFG.refreshTtl);
    DB.sessions.refreshFamilies[family] = { userId: u.id, currentJti: jti, createdAt: now() };
    store.save();
    res.cookie('access', access, { httpOnly:true, sameSite:'strict', secure:CFG.prod, domain: CFG.cookieDomain || undefined, maxAge: 15*60_000 });
    res.cookie('refresh', refresh, { httpOnly:true, sameSite:'strict', secure:CFG.prod, domain: CFG.cookieDomain || undefined, maxAge: 30*24*60*60_000 });
    bus.publish(E.USER_LOGIN, { actor:{ id:u.id, username:u.username, role:u.role }, data:{ ip:req.ip } });
    /* bot accounts also get a bot scoped token in response */
    let botToken = null;
    if (u.isBot) {
      const raw = crypto.randomBytes(24).toString('hex');
      DB.botTokens[sha256(raw)] = { botId: u.id, scopes: u.scopes||[], createdAt: now() }; store.save();
      botToken = raw;
    }
    return res.json({ ok:true, accessToken: access, refreshToken: refresh, user: pubUser(u, true), botToken });
  } catch (e) { next(e); }
});
app.post('/api/auth/refresh', limiter('auth'), (req,res,next)=>{
  try {
    const tok = (req.body && req.body.refreshToken) || req.cookies?.refresh;
    if (!tok) return res.status(401).json({ error:'no_refresh' });
    const p = jwtLib.verify(tok, CFG.jwtRefreshSecret);
    if (!p || p.t !== 'refresh') return res.status(401).json({ error:'invalid_refresh' });
    const fam = DB.sessions.refreshFamilies[p.fam];
    if (!fam || fam.userId !== p.sub) { bus.publish(E.REFRESH_REUSE, { data:{ family:p.fam } }); return res.status(401).json({ error:'invalid_family' }); }
    if (fam.currentJti !== p.jti) {
      /* reuse detected => revoke entire family */
      delete DB.sessions.refreshFamilies[p.fam];
      bus.publish(E.REFRESH_REUSE, { actor:{ id:p.sub }, data:{ family:p.fam } });
      store.save(); return res.status(401).json({ error:'refresh_reuse_revoked' });
    }
    const u = DB.users[p.sub]; if (!u) return res.status(401).json({ error:'no_user' });
    const access = jwtLib.signAccess(u, CFG.jwtSecret, CFG.accessTtl);
    const { token: refresh, jti } = jwtLib.signRefresh(u, CFG.jwtRefreshSecret, CFG.refreshTtl, p.fam);
    fam.currentJti = jti; store.save();
    res.cookie('access', access, { httpOnly:true, sameSite:'strict', secure:CFG.prod, maxAge: 15*60_000 });
    res.cookie('refresh', refresh, { httpOnly:true, sameSite:'strict', secure:CFG.prod, maxAge: 30*24*60*60_000 });
    bus.publish(E.SESSION_REFRESHED, { actor:{ id:u.id } });
    return res.json({ ok:true, accessToken: access, refreshToken: refresh });
  } catch (e) { next(e); }
});
app.post('/api/auth/logout', authRequired, (req,res)=>{
  const tok = req.cookies?.refresh;
  if (tok) { const p = jwtLib.verify(tok, CFG.jwtRefreshSecret); if (p?.fam) delete DB.sessions.refreshFamilies[p.fam]; }
  res.clearCookie('access'); res.clearCookie('refresh');
  bus.publish(E.USER_LOGOUT, { actor:{ id:req.user.id } });
  store.save(); res.json({ ok:true });
});
app.get('/api/auth/me', authRequired, (req,res)=> res.json(pubUser(req.user, true)));

/* --- users --- */
app.get('/api/users/search', authOptional, limiter('search'), (req,res)=>{
  const q = lower(req.query.q||'').trim(); if (!q) return res.json([]);
  const list = Object.values(DB.users).filter(u => !u.isBot || isMod(req.user));
  const prefix = list.filter(u => u.usernameLower.startsWith(q));
  const fuzzy  = list.filter(u => !u.usernameLower.startsWith(q) && u.usernameLower.includes(q));
  res.json([...prefix, ...fuzzy].slice(0,50).map(u => pubUser(u)));
});
app.get('/api/users/:name', authOptional, (req,res)=>{
  const u = getUserByName(req.params.name); if (!u) return res.status(404).json({ error:'not_found' });
  res.json(pubUser(u));
});
app.get('/api/users/:name/followers', authOptional, (req,res)=>{
  const u = getUserByName(req.params.name); if (!u) return res.status(404).json({ error:'not_found' });
  res.json(Object.values(DB.follows).filter(f=>f.followingId===u.id).map(f => pubUser(DB.users[f.followerId])).filter(Boolean));
});
app.get('/api/users/:name/following', authOptional, (req,res)=>{
  const u = getUserByName(req.params.name); if (!u) return res.status(404).json({ error:'not_found' });
  res.json(Object.values(DB.follows).filter(f=>f.followerId===u.id).map(f => pubUser(DB.users[f.followingId])).filter(Boolean));
});
app.get('/api/users/:name/badges', (req,res)=>{ const u=getUserByName(req.params.name); if(!u) return res.status(404).json({error:'not_found'}); res.json(u.badges||[]); });

/* --- follows + requests --- */
app.post('/api/users/:name/follow', authRequired, limiter('follow'), (req,res)=>{
  const target = getUserByName(req.params.name); if (!target) return res.status(404).json({ error:'not_found' });
  if (target.id === req.user.id) return res.status(400).json({ error:'no_self_follow' });
  const exists = Object.values(DB.follows).find(f => f.followerId===req.user.id && f.followingId===target.id);
  if (exists) return res.status(409).json({ error:'already_following' });
  if (target.private) {
    const dup = Object.values(DB.followRequests).find(r => r.fromId===req.user.id && r.toId===target.id && r.status==='pending');
    if (dup) return res.status(409).json({ error:'request_pending' });
    const id = uid();
    DB.followRequests[id] = { id, fromId:req.user.id, toId:target.id, status:'pending', createdAt: now() };
    store.save();
    bus.publish(E.FOLLOW_REQUESTED, { actor:{ id:req.user.id, username:req.user.username }, target:{ id:target.id, username:target.username } });
    bus.emitTo('u:'+target.id, E.FOLLOW_REQUESTED, { actor:{ id:req.user.id, username:req.user.username } });
    return res.json({ ok:true, requested:true });
  }
  const id = uid();
  DB.follows[id] = { id, followerId:req.user.id, followingId:target.id, createdAt: now() };
  store.save();
  bus.publish(E.FOLLOW_CREATED, { actor:{ id:req.user.id, username:req.user.username }, target:{ id:target.id, username:target.username }, data:{ targetId: target.id, targetUsername: target.username } });
  bus.emitTo('u:'+target.id, E.FOLLOW_CREATED, { actor:{ id:req.user.id, username:req.user.username } });
  res.json({ ok:true, following:true });
});
app.post('/api/users/:name/unfollow', authRequired, (req,res)=>{
  const target = getUserByName(req.params.name); if (!target) return res.status(404).json({ error:'not_found' });
  const f = Object.values(DB.follows).find(x => x.followerId===req.user.id && x.followingId===target.id);
  if (!f) return res.status(404).json({ error:'not_following' });
  delete DB.follows[f.id]; store.save();
  bus.publish(E.FOLLOW_REMOVED, { actor:{ id:req.user.id }, target:{ id:target.id } });
  res.json({ ok:true });
});
app.get('/api/follow-requests/incoming', authRequired, (req,res)=> res.json(Object.values(DB.followRequests).filter(r=>r.toId===req.user.id && r.status==='pending')));
app.get('/api/follow-requests/outgoing', authRequired, (req,res)=> res.json(Object.values(DB.followRequests).filter(r=>r.fromId===req.user.id && r.status==='pending')));
app.post('/api/follow-requests/:fromName/accept', authRequired, (req,res)=>{
  const from = getUserByName(req.params.fromName); if (!from) return res.status(404).json({ error:'not_found' });
  const r = Object.values(DB.followRequests).find(x => x.fromId===from.id && x.toId===req.user.id && x.status==='pending');
  if (!r) return res.status(404).json({ error:'no_request' });
  r.status = 'accepted';
  const id = uid();
  DB.follows[id] = { id, followerId:from.id, followingId:req.user.id, createdAt: now() };
  store.save();
  bus.publish(E.FOLLOW_ACCEPTED, { actor:{ id:req.user.id }, target:{ id:from.id } });
  bus.publish(E.FOLLOW_CREATED, { actor:{ id:from.id, username:from.username }, target:{ id:req.user.id, username:req.user.username }, data:{ targetId:req.user.id, targetUsername:req.user.username } });
  res.json({ ok:true });
});
app.post('/api/follow-requests/:fromName/reject', authRequired, (req,res)=>{
  const from = getUserByName(req.params.fromName); if (!from) return res.status(404).json({ error:'not_found' });
  const r = Object.values(DB.followRequests).find(x => x.fromId===from.id && x.toId===req.user.id && x.status==='pending');
  if (!r) return res.status(404).json({ error:'no_request' });
  r.status = 'rejected'; store.save();
  bus.publish(E.FOLLOW_REJECTED, { actor:{ id:req.user.id }, target:{ id:from.id } });
  res.json({ ok:true });
});
app.post('/api/follow-requests/:toName/cancel', authRequired, (req,res)=>{
  const to = getUserByName(req.params.toName); if (!to) return res.status(404).json({ error:'not_found' });
  const r = Object.values(DB.followRequests).find(x => x.fromId===req.user.id && x.toId===to.id && x.status==='pending');
  if (!r) return res.status(404).json({ error:'no_request' });
  r.status='canceled'; store.save();
  bus.publish(E.FOLLOW_CANCELED, { actor:{ id:req.user.id }, target:{ id:to.id } });
  res.json({ ok:true });
});

/* --- block / mute --- */
app.post('/api/users/:name/block', authRequired, (req,res)=>{ const t=getUserByName(req.params.name); if(!t) return res.status(404).json({error:'not_found'}); DB.blocks[req.user.id] ||= {}; DB.blocks[req.user.id][t.id]=now(); store.save(); bus.publish(E.USER_BLOCKED,{actor:{id:req.user.id},target:{id:t.id}}); res.json({ok:true}); });
app.post('/api/users/:name/unblock', authRequired, (req,res)=>{ const t=getUserByName(req.params.name); if(!t) return res.status(404).json({error:'not_found'}); if(DB.blocks[req.user.id]) delete DB.blocks[req.user.id][t.id]; store.save(); res.json({ok:true}); });
app.post('/api/users/:name/mute', authRequired, (req,res)=>{ const t=getUserByName(req.params.name); if(!t) return res.status(404).json({error:'not_found'}); DB.mutes[req.user.id] ||= {}; DB.mutes[req.user.id][t.id]=now(); store.save(); bus.publish(E.USER_MUTED,{actor:{id:req.user.id},target:{id:t.id}}); res.json({ok:true}); });
app.post('/api/users/:name/unmute', authRequired, (req,res)=>{ const t=getUserByName(req.params.name); if(!t) return res.status(404).json({error:'not_found'}); if(DB.mutes[req.user.id]) delete DB.mutes[req.user.id][t.id]; store.save(); res.json({ok:true}); });

/* --- settings --- */
app.get('/api/settings', authRequired, (req,res)=> res.json(ensureSettings(req.user.id)));
app.patch('/api/settings', authRequired, (req,res)=>{
  const cur = ensureSettings(req.user.id);
  const patch = req.body || {};
  Object.assign(cur, patch);
  store.save();
  bus.emitTo('u:'+req.user.id, E.USER_SETTINGS_SYNCED, cur);
  bus.publish(E.USER_SETTINGS_SYNCED, { actor:{ id:req.user.id } });
  res.json(cur);
});

/* --- media upload --- */
app.post('/api/media/upload', authRequired, limiter('upload'), memoryUpload.single('file'), (req,res,next)=>{
  try {
    if (crisis.isOn()) return res.status(503).json({ error:'crisis_mode' });
    if (!req.file) return res.status(400).json({ error:'no_file' });
    const meta = persistUpload(req, req.file, req.body?.purpose || 'media');
    res.json(meta);
  } catch (e) { bus.publish(E.UPLOAD_BLOCKED, { actor:req.actor, data:{ error:e.message } }); next(e); }
});

/* --- posts --- */
app.post('/api/posts', authRequired, limiter('post'), (req,res,next)=>{
  try {
    if (crisis.isOn()) return res.status(503).json({ error:'crisis_mode' });
    const data = validate(Schemas.postCreate, req.body||{});
    const id = uid();
    const post = { id, authorId:req.user.id, authorUsername:req.user.username, ...data, createdAt: now(), reactions:{}, deletedAt:null };
    DB.posts[id] = post; store.save();
    bus.publish(E.POST_CREATED, { actor:{ id:req.user.id, username:req.user.username }, target:{ id }, data:{ id, authorId:req.user.id, authorUsername:req.user.username, text:data.text, communityId:data.communityId, channelId:data.channelId, visibility:data.visibility } });
    if (post.communityId) bus.emitTo('community:'+post.communityId, E.POST_CREATED, post);
    else if (post.channelId) bus.emitTo('ch:'+post.channelId, E.POST_CREATED, post);
    else if (post.visibility==='public') bus.emitTo('public', E.POST_CREATED, post);
    res.json(post);
  } catch (e) { next(e); }
});
app.get('/api/posts/:id', authOptional, (req,res)=>{ const p = DB.posts[req.params.id]; if(!p||p.deletedAt) return res.status(404).json({error:'not_found'}); res.json(p); });
app.patch('/api/posts/:id', authRequired, (req,res)=>{ const p=DB.posts[req.params.id]; if(!p||p.deletedAt) return res.status(404).json({error:'not_found'}); if(p.authorId!==req.user.id && !isMod(req.user)) return res.status(403).json({error:'forbidden'}); Object.assign(p, req.body||{}, { authorId:p.authorId, id:p.id }); p.updatedAt=now(); store.save(); bus.publish(E.POST_UPDATED,{actor:{id:req.user.id},target:{id:p.id}}); res.json(p); });
app.delete('/api/posts/:id', authRequired, (req,res)=>{ const p=DB.posts[req.params.id]; if(!p||p.deletedAt) return res.status(404).json({error:'not_found'}); if(p.authorId!==req.user.id && !isMod(req.user)) return res.status(403).json({error:'forbidden'}); p.deletedAt = now(); store.save(); bus.publish(E.POST_DELETED,{actor:{id:req.user.id},target:{id:p.id}}); res.json({ok:true}); });

/* --- reactions --- */
app.post('/api/posts/:id/react', authRequired, limiter('reaction'), (req,res,next)=>{
  try {
    const p = DB.posts[req.params.id]; if(!p||p.deletedAt) return res.status(404).json({error:'not_found'});
    const { kind } = validate(Schemas.reactionCreate, req.body||{});
    p.reactions = p.reactions || {};
    p.reactions[kind] = p.reactions[kind] || {};
    p.reactions[kind][req.user.id] = now();
    store.save();
    const counts = Object.fromEntries(Object.entries(p.reactions).map(([k,v])=>[k, Object.keys(v).length]));
    bus.publish(E.POST_REACTED, { actor:{ id:req.user.id }, target:{ id:p.id }, data:{ id:p.id, postId:p.id, authorId:req.user.id, kind, counts } });
    res.json({ ok:true, counts });
  } catch (e) { next(e); }
});
app.get('/api/posts/:id/reactions', (req,res)=>{ const p=DB.posts[req.params.id]; if(!p) return res.status(404).json({error:'not_found'}); const counts=Object.fromEntries(Object.entries(p.reactions||{}).map(([k,v])=>[k,Object.keys(v).length])); res.json(counts); });

/* --- comments --- */
app.post('/api/posts/:id/comments', authRequired, limiter('comment'), (req,res,next)=>{
  try {
    if (crisis.isOn()) return res.status(503).json({ error:'crisis_mode' });
    const p = DB.posts[req.params.id]; if(!p||p.deletedAt) return res.status(404).json({error:'not_found'});
    const data = validate(Schemas.commentCreate, req.body||{});
    const id = uid();
    const c = { id, postId:p.id, authorId:req.user.id, authorUsername:req.user.username, parentId: data.parentId||null, text:data.text, media:data.media||[], createdAt: now(), likes:{}, deletedAt:null };
    DB.comments[id] = c; store.save();
    bus.publish(E.COMMENT_CREATED, { actor:{ id:req.user.id, username:req.user.username }, target:{ id }, data:{ id, postId:p.id, authorId:req.user.id, authorUsername:req.user.username, text:data.text } });
    bus.emitTo('post:'+p.id, E.COMMENT_CREATED, c);
    res.json(c);
  } catch (e) { next(e); }
});
app.get('/api/posts/:id/comments', authOptional, (req,res)=>{ res.json(Object.values(DB.comments).filter(c => c.postId===req.params.id && !c.deletedAt && !c.parentId)); });
app.get('/api/comments/:id/replies', authOptional, (req,res)=>{ res.json(Object.values(DB.comments).filter(c => c.parentId===req.params.id && !c.deletedAt)); });
app.patch('/api/comments/:id', authRequired, (req,res)=>{ const c=DB.comments[req.params.id]; if(!c||c.deletedAt) return res.status(404).json({error:'not_found'}); if(c.authorId!==req.user.id && !isMod(req.user)) return res.status(403).json({error:'forbidden'}); c.text=String(req.body?.text||c.text).slice(0,2000); c.updatedAt=now(); store.save(); bus.publish(E.COMMENT_UPDATED,{actor:{id:req.user.id},target:{id:c.id}}); res.json(c); });
app.delete('/api/comments/:id', authRequired, (req,res)=>{ const c=DB.comments[req.params.id]; if(!c||c.deletedAt) return res.status(404).json({error:'not_found'}); if(c.authorId!==req.user.id && !isMod(req.user)) return res.status(403).json({error:'forbidden'}); c.deletedAt=now(); store.save(); bus.publish(E.COMMENT_DELETED,{actor:{id:req.user.id},target:{id:c.id}}); res.json({ok:true}); });
app.post('/api/comments/:id/like', authRequired, (req,res)=>{ const c=DB.comments[req.params.id]; if(!c||c.deletedAt) return res.status(404).json({error:'not_found'}); c.likes[req.user.id]=now(); store.save(); bus.publish(E.COMMENT_LIKED,{actor:{id:req.user.id},target:{id:c.id}}); res.json({likes:Object.keys(c.likes).length}); });
app.post('/api/comments/:id/report', authRequired, limiter('report'), (req,res)=>{ const c=DB.comments[req.params.id]; if(!c) return res.status(404).json({error:'not_found'}); const id=uid(); DB.reports[id] = { id, by:req.user.id, byUsername:req.user.username, targetType:'comment', targetId:c.id, category:String(req.body?.category||'other').slice(0,64), reason:String(req.body?.reason||'').slice(0,500), createdAt: now(), status:'open' }; store.save(); bus.publish(E.REPORT_CREATED, { actor:{id:req.user.id, username:req.user.username}, target:{id:c.id}, data:{ ...DB.reports[id] } }); res.json({ok:true, id}); });

/* --- search --- */
app.get('/api/search', authOptional, limiter('search'), (req,res,next)=>{
  try {
    const { q, kind } = validate(Schemas.searchQuery, { q:req.query.q, kind:req.query.kind });
    const ql = lower(q);
    const result = { users:[], posts:[], tags:[], communities:[], servers:[] };
    if (kind==='user' || kind==='all') result.users = Object.values(DB.users).filter(u => u.usernameLower.includes(ql)).slice(0,20).map(u=>pubUser(u));
    if (kind==='post' || kind==='all') result.posts = Object.values(DB.posts).filter(p => !p.deletedAt && (p.text||'').toLowerCase().includes(ql)).slice(0,20);
    if (kind==='tag'  || kind==='all') result.tags = Object.values(DB.posts).flatMap(p=>p.tags||[]).filter(t=>String(t).toLowerCase().includes(ql)).slice(0,20);
    if (kind==='community' || kind==='all') result.communities = Object.values(DB.communities).filter(c=>String(c.name||'').toLowerCase().includes(ql)).slice(0,20);
    if (kind==='server' || kind==='all') result.servers = Object.values(DB.servers).filter(s=>String(s.name||'').toLowerCase().includes(ql)).slice(0,20);
    if (req.user) { DB.searchHistory[req.user.id] = (DB.searchHistory[req.user.id]||[]).slice(-49).concat([{ q, ts:now() }]); store.save(); }
    res.json(result);
  } catch (e) { next(e); }
});
app.get('/api/search/history', authRequired, (req,res)=> res.json(DB.searchHistory[req.user.id]||[]));
app.delete('/api/search/history', authRequired, (req,res)=>{ DB.searchHistory[req.user.id]=[]; store.save(); res.json({ok:true}); });
app.get('/api/search/saved', authRequired, (req,res)=> res.json(DB.savedSearches[req.user.id]||[]));
app.post('/api/search/saved', authRequired, (req,res)=>{ DB.savedSearches[req.user.id] ||= []; const item = { id: uid(), q:String(req.body?.q||'').slice(0,120), createdAt: now() }; DB.savedSearches[req.user.id].push(item); store.save(); res.json(item); });
app.delete('/api/search/saved/:id', authRequired, (req,res)=>{ DB.savedSearches[req.user.id] = (DB.savedSearches[req.user.id]||[]).filter(s=>s.id!==req.params.id); store.save(); res.json({ok:true}); });

/* --- hashtags --- */
app.post('/api/hashtags/:tag/follow', authRequired, (req,res)=>{ DB.hashtagFollows[req.user.id] ||= {}; DB.hashtagFollows[req.user.id][lower(req.params.tag)] = now(); store.save(); res.json({ok:true}); });
app.post('/api/hashtags/:tag/unfollow', authRequired, (req,res)=>{ if (DB.hashtagFollows[req.user.id]) delete DB.hashtagFollows[req.user.id][lower(req.params.tag)]; store.save(); res.json({ok:true}); });
app.get('/api/hashtags/trending', (_req,res)=>{
  const counts = {}; const since = now() - 24*60*60_000;
  for (const p of Object.values(DB.posts)) if (!p.deletedAt && p.createdAt >= since) for (const t of p.tags||[]) counts[lower(t)] = (counts[lower(t)]||0)+1;
  res.json(Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,30).map(([tag,count])=>({tag,count})));
});

/* --- feed --- */
app.get('/api/feed', authRequired, (req,res)=>{
  const followingIds = new Set(Object.values(DB.follows).filter(f=>f.followerId===req.user.id).map(f=>f.followingId));
  followingIds.add(req.user.id);
  const items = Object.values(DB.posts).filter(p => !p.deletedAt && !p.communityId && !p.channelId && (p.visibility==='public' || followingIds.has(p.authorId))).sort((a,b)=>b.createdAt-a.createdAt).slice(0,100);
  res.json(items);
});
app.get('/api/feed/explore', authOptional, (_req,res)=>{
  res.json(Object.values(DB.posts).filter(p=>!p.deletedAt && !p.communityId && !p.channelId && p.visibility==='public').sort((a,b)=>b.createdAt-a.createdAt).slice(0,50));
});
app.get('/api/feed/hashtag/:tag', authOptional, (req,res)=>{
  const t = lower(req.params.tag);
  res.json(Object.values(DB.posts).filter(p=>!p.deletedAt && !p.communityId && !p.channelId && p.visibility==='public' && (p.tags||[]).map(lower).includes(t)).sort((a,b)=>b.createdAt-a.createdAt).slice(0,50));
});

/* --- communities --- */
app.post('/api/communities', authRequired, (req,res)=>{ if (crisis.isOn()) return res.status(503).json({error:'crisis_mode'}); const id=uid(); const c={ id, name:String(req.body?.name||'').slice(0,64), description:String(req.body?.description||'').slice(0,500), ownerId:req.user.id, createdAt: now(), members:{ [req.user.id]: now() }, mods:[req.user.id], rules:[], flairs:[], banner:null }; DB.communities[id]=c; store.save(); bus.publish(E.COMMUNITY_CREATED,{actor:{id:req.user.id},target:{id}}); res.json(c); });
app.post('/api/communities/:id/banner', authRequired, memoryUpload.single('file'), (req,res,next)=>{ try { const c=DB.communities[req.params.id]; if(!c) return res.status(404).json({error:'not_found'}); if(!req.file) return res.status(400).json({error:'no_file'}); const meta=persistUpload(req,req.file,'banner'); c.banner = meta.url; store.save(); res.json(c); } catch (e) { next(e); } });
app.post('/api/communities/:id/join', authRequired, (req,res)=>{ const c=DB.communities[req.params.id]; if(!c) return res.status(404).json({error:'not_found'}); c.members[req.user.id]=now(); store.save(); res.json({ok:true}); });
app.post('/api/communities/:id/leave', authRequired, (req,res)=>{ const c=DB.communities[req.params.id]; if(!c) return res.status(404).json({error:'not_found'}); delete c.members[req.user.id]; store.save(); res.json({ok:true}); });
app.get('/api/communities/:id/feed', authRequired, (req,res)=>{ const c=DB.communities[req.params.id]; if(!c) return res.status(404).json({error:'not_found'}); res.json(Object.values(DB.posts).filter(p=>!p.deletedAt && p.communityId===c.id).sort((a,b)=>b.createdAt-a.createdAt).slice(0,100)); });
app.get('/api/communities/recommendations', authRequired, (req,res)=>{ res.json(Object.values(DB.communities).filter(c=>!c.members[req.user.id]).slice(0,10)); });
app.get('/api/communities/:id/mods', (req,res)=>{ const c=DB.communities[req.params.id]; if(!c) return res.status(404).json({error:'not_found'}); res.json(c.mods||[]); });
app.post('/api/communities/:id/mods', authRequired, (req,res)=>{ const c=DB.communities[req.params.id]; if(!c) return res.status(404).json({error:'not_found'}); if(c.ownerId!==req.user.id && !isAdmin(req.user)) return res.status(403).json({error:'forbidden'}); const u=getUserByName(req.body?.username||''); if(!u) return res.status(404).json({error:'no_user'}); c.mods=Array.from(new Set([...(c.mods||[]),u.id])); store.save(); res.json(c); });
app.delete('/api/communities/:id/mods/:username', authRequired, (req,res)=>{ const c=DB.communities[req.params.id]; if(!c) return res.status(404).json({error:'not_found'}); if(c.ownerId!==req.user.id && !isAdmin(req.user)) return res.status(403).json({error:'forbidden'}); const u=getUserByName(req.params.username); if(!u) return res.status(404).json({error:'no_user'}); c.mods=(c.mods||[]).filter(id=>id!==u.id); store.save(); res.json(c); });
app.post('/api/communities/:id/rules', authRequired, (req,res)=>{ const c=DB.communities[req.params.id]; if(!c) return res.status(404).json({error:'not_found'}); if(c.ownerId!==req.user.id && !(c.mods||[]).includes(req.user.id) && !isAdmin(req.user)) return res.status(403).json({error:'forbidden'}); c.rules=Array.isArray(req.body?.rules)?req.body.rules.slice(0,40).map(r=>String(r).slice(0,300)):c.rules; store.save(); res.json(c); });
app.post('/api/communities/:id/flairs', authRequired, (req,res)=>{ const c=DB.communities[req.params.id]; if(!c) return res.status(404).json({error:'not_found'}); if(c.ownerId!==req.user.id && !(c.mods||[]).includes(req.user.id) && !isAdmin(req.user)) return res.status(403).json({error:'forbidden'}); c.flairs=Array.isArray(req.body?.flairs)?req.body.flairs.slice(0,30).map(f=>String(f).slice(0,40)):c.flairs; store.save(); res.json(c); });

/* --- servers + channels + invites + webhooks --- */
app.post('/api/servers', authRequired, (req,res,next)=>{ try { if (crisis.isOn()) return res.status(503).json({error:'crisis_mode'}); const data=validate(Schemas.serverCreate, req.body||{}); const id=uid(); const s={ id, ...data, ownerId:req.user.id, createdAt:now(), mods:[req.user.id], banner:null, icon:null, channels:{} }; DB.servers[id]=s; DB.serverSettings[id]=DB.serverSettings[id]||{ slowMode:0, defaultRole:'member', maxChannels:50 }; store.save(); bus.publish(E.SERVER_CREATED,{actor:{id:req.user.id},target:{id}}); res.json(s); } catch (e) { next(e); } });
app.get('/api/servers/:id', authOptional, (req,res)=>{ const s=DB.servers[req.params.id]; if(!s) return res.status(404).json({error:'not_found'}); res.json(s); });
app.get('/api/servers/:id/settings', (req,res)=> res.json(DB.serverSettings[req.params.id]||{}));
app.patch('/api/servers/:id/settings', authRequired, (req,res)=>{ const s=DB.servers[req.params.id]; if(!s) return res.status(404).json({error:'not_found'}); if(s.ownerId!==req.user.id && !(s.mods||[]).includes(req.user.id) && !isAdmin(req.user)) return res.status(403).json({error:'forbidden'}); DB.serverSettings[s.id]=Object.assign(DB.serverSettings[s.id]||{}, req.body||{}); store.save(); res.json(DB.serverSettings[s.id]); });
app.post('/api/servers/:id/banner', authRequired, memoryUpload.single('file'), (req,res,next)=>{ try { const s=DB.servers[req.params.id]; if(!s) return res.status(404).json({error:'not_found'}); if(!req.file) return res.status(400).json({error:'no_file'}); const m=persistUpload(req,req.file,'banner'); s.banner=m.url; store.save(); res.json(s); } catch (e) { next(e); } });
app.post('/api/servers/:id/icon', authRequired, memoryUpload.single('file'), (req,res,next)=>{ try { const s=DB.servers[req.params.id]; if(!s) return res.status(404).json({error:'not_found'}); if(!req.file) return res.status(400).json({error:'no_file'}); const m=persistUpload(req,req.file,'icon'); s.icon=m.url; store.save(); res.json(s); } catch (e) { next(e); } });
app.post('/api/servers/:id/channels', authRequired, (req,res,next)=>{ try { const s=DB.servers[req.params.id]; if(!s) return res.status(404).json({error:'not_found'}); if(s.ownerId!==req.user.id && !(s.mods||[]).includes(req.user.id) && !isAdmin(req.user)) return res.status(403).json({error:'forbidden'}); const data=validate(Schemas.channelCreate, req.body||{}); const id=uid(); const ch={ id, serverId:s.id, name:data.name, kind:data.kind, slowMode:0, frozenUntil:0, createdAt: now() }; DB.channels[id]=ch; s.channels[id]=true; store.save(); bus.publish(E.CHANNEL_CREATED,{actor:{id:req.user.id},target:{id},data:{serverId:s.id}}); res.json(ch); } catch (e) { next(e); } });
app.post('/api/channels/:id/slow-mode', authRequired, (req,res)=>{ const ch=DB.channels[req.params.id]; if(!ch) return res.status(404).json({error:'not_found'}); ch.slowMode = Math.max(0,Math.min(3600, parseInt(req.body?.seconds||0,10))); store.save(); res.json(ch); });
app.post('/api/servers/:id/invites', authRequired, (req,res)=>{ const s=DB.servers[req.params.id]; if(!s) return res.status(404).json({error:'not_found'}); const code=crypto.randomBytes(5).toString('hex'); const ttl=Math.min(60*60*24*30, parseInt(req.body?.ttl||60*60*24,10)); const inv={ code, serverId:s.id, by:req.user.id, expiresAt: now()+ttl*1000, used:0 }; DB.invites[code]=inv; store.save(); bus.publish(E.INVITE_CREATED,{actor:{id:req.user.id},target:{id:code}}); res.json(inv); });
app.post('/api/invites/:code/accept', authRequired, (req,res)=>{ const inv=DB.invites[req.params.code]; if(!inv) return res.status(404).json({error:'not_found'}); if(inv.expiresAt<now()) return res.status(410).json({error:'expired'}); inv.used += 1; DB.invitesAccepted[`${inv.code}:${req.user.id}`] = now(); store.save(); bus.publish(E.INVITE_ACCEPTED,{actor:{id:req.user.id},target:{id:inv.code},data:{serverId:inv.serverId}}); res.json({ok:true, serverId:inv.serverId}); });
app.post('/api/servers/:id/webhooks', authRequired, (req,res)=>{ const s=DB.servers[req.params.id]; if(!s) return res.status(404).json({error:'not_found'}); if(s.ownerId!==req.user.id && !(s.mods||[]).includes(req.user.id) && !isAdmin(req.user)) return res.status(403).json({error:'forbidden'}); const id=uid(); const token=crypto.randomBytes(16).toString('hex'); const hook={ id, serverId:s.id, channelId:String(req.body?.channelId||''), name:String(req.body?.name||'webhook').slice(0,64), token, createdAt: now() }; DB.webhooks[id]=hook; store.save(); res.json(hook); });
app.post('/api/webhooks/:id/:token', (req,res)=>{ const h=DB.webhooks[req.params.id]; if(!h || h.token !== req.params.token) return res.status(404).json({error:'not_found'}); const text=String(req.body?.text||'').slice(0,4000); const ch=DB.channels[h.channelId]; if(!ch) return res.status(404).json({error:'channel_not_found'}); const id=uid(); const m={ id, channelId:ch.id, authorId:'webhook:'+h.id, authorUsername:h.name, text, media:[], createdAt: now() }; DB.messages[id]=m; store.save(); bus.publish(E.MESSAGE_CREATED, { actor:{id:'webhook:'+h.id, username:h.name }, target:{id}, data:{ id, channelId:ch.id, authorId:'webhook:'+h.id, text } }); bus.emitTo('ch:'+ch.id, E.MESSAGE_CREATED, m); res.json({ok:true, id}); });
app.get('/api/servers/:id/mods', (req,res)=>{ const s=DB.servers[req.params.id]; if(!s) return res.status(404).json({error:'not_found'}); res.json(s.mods||[]); });
app.post('/api/servers/:id/mods', authRequired, (req,res)=>{ const s=DB.servers[req.params.id]; if(!s) return res.status(404).json({error:'not_found'}); if(s.ownerId!==req.user.id && !isAdmin(req.user)) return res.status(403).json({error:'forbidden'}); const u=getUserByName(req.body?.username||''); if(!u) return res.status(404).json({error:'no_user'}); s.mods=Array.from(new Set([...(s.mods||[]), u.id])); store.save(); res.json(s); });
app.delete('/api/servers/:id/mods/:username', authRequired, (req,res)=>{ const s=DB.servers[req.params.id]; if(!s) return res.status(404).json({error:'not_found'}); if(s.ownerId!==req.user.id && !isAdmin(req.user)) return res.status(403).json({error:'forbidden'}); const u=getUserByName(req.params.username); if(!u) return res.status(404).json({error:'no_user'}); s.mods=(s.mods||[]).filter(id=>id!==u.id); store.save(); res.json(s); });

/* --- messages (channels) --- */
app.post('/api/channels/:id/messages', authRequired, limiter('message'), (req,res,next)=>{
  try {
    if (crisis.isOn()) return res.status(503).json({error:'crisis_mode'});
    const ch = DB.channels[req.params.id]; if(!ch) return res.status(404).json({error:'not_found'});
    if (ch.frozenUntil && ch.frozenUntil > now()) return res.status(423).json({error:'channel_frozen'});
    const data = validate(Schemas.msgCreate, req.body||{});
    const id = uid();
    const m = { id, channelId:ch.id, authorId:req.user.id, authorUsername:req.user.username, text:data.text, media:data.media, createdAt: now(), editedAt:0, deletedAt:0 };
    DB.messages[id] = m; store.save();
    bus.publish(E.MESSAGE_CREATED, { actor:{ id:req.user.id, username:req.user.username }, target:{ id }, data:{ id, channelId:ch.id, authorId:req.user.id, authorUsername:req.user.username, text:data.text } });
    bus.emitTo('ch:'+ch.id, E.MESSAGE_CREATED, m);
    res.json(m);
  } catch (e) { next(e); }
});
app.get('/api/channels/:id/messages', authRequired, (req,res)=>{ res.json(Object.values(DB.messages).filter(m=>m.channelId===req.params.id && !m.deletedAt).sort((a,b)=>a.createdAt-b.createdAt).slice(-200)); });
app.patch('/api/messages/:id', authRequired, (req,res)=>{ const m=DB.messages[req.params.id]; if(!m||m.deletedAt) return res.status(404).json({error:'not_found'}); if(m.authorId!==req.user.id && !isMod(req.user)) return res.status(403).json({error:'forbidden'}); m.text=String(req.body?.text||m.text).slice(0,4000); m.editedAt=now(); store.save(); bus.publish(E.MESSAGE_UPDATED,{actor:{id:req.user.id},target:{id:m.id}}); bus.emitTo('ch:'+m.channelId,E.MESSAGE_UPDATED,m); res.json(m); });
app.delete('/api/messages/:id', authRequired, (req,res)=>{ const m=DB.messages[req.params.id]; if(!m||m.deletedAt) return res.status(404).json({error:'not_found'}); if(m.authorId!==req.user.id && !isMod(req.user)) return res.status(403).json({error:'forbidden'}); m.deletedAt=now(); store.save(); bus.publish(E.MESSAGE_DELETED,{actor:{id:req.user.id},target:{id:m.id}}); bus.emitTo('ch:'+m.channelId,E.MESSAGE_DELETED,{id:m.id}); res.json({ok:true}); });
app.post('/api/messages/:id/pin', authRequired, modOrAdmin, (req,res)=>{ const m=DB.messages[req.params.id]; if(!m) return res.status(404).json({error:'not_found'}); m.pinned=!m.pinned; store.save(); bus.publish(E.MESSAGE_PINNED,{actor:{id:req.user.id},target:{id:m.id},data:{pinned:!!m.pinned}}); res.json(m); });

/* --- DMs --- */
function dmId(a,b){ return [a,b].sort().join(':'); }
app.post('/api/dms/:username', authRequired, limiter('dm'), (req,res,next)=>{
  try {
    if (crisis.isOn()) return res.status(503).json({error:'crisis_mode'});
    const t = getUserByName(req.params.username); if(!t) return res.status(404).json({error:'not_found'});
    if (DB.blocks[t.id]?.[req.user.id]) return res.status(403).json({error:'blocked_by_recipient'});
    const settings = ensureSettings(t.id);
    const isFollower = !!Object.values(DB.follows).find(f => f.followerId===t.id && f.followingId===req.user.id);
    if (!settings.dmFromStrangers && !isFollower && !isMod(req.user)) return res.status(403).json({error:'dm_disabled'});
    const data = validate(Schemas.dmCreate, req.body||{});
    const id = uid(); const did = dmId(req.user.id, t.id);
    const m = { id, did, fromId: req.user.id, toId: t.id, text:data.text, media:data.media||[], createdAt: now(), readAt:0 };
    DB.dms[id] = m; DB.dmIndex[did] = (DB.dmIndex[did]||[]).concat(id); store.save();
    bus.publish(E.DM_CREATED, { actor:{ id:req.user.id, username:req.user.username }, target:{ id:t.id, username:t.username }, data:{ id, did, text:data.text, authorId:req.user.id, authorUsername:req.user.username } });
    bus.emitTo('dm:'+did, E.DM_CREATED, m);
    bus.emitTo('u:'+t.id, E.DM_CREATED, m);
    res.json(m);
  } catch (e) { next(e); }
});
app.get('/api/dms/:username', authRequired, (req,res)=>{ const t=getUserByName(req.params.username); if(!t) return res.status(404).json({error:'not_found'}); const did=dmId(req.user.id,t.id); res.json((DB.dmIndex[did]||[]).map(id=>DB.dms[id]).filter(Boolean)); });
app.get('/api/dms', authRequired, (req,res)=>{
  const ids = new Set();
  for (const did of Object.keys(DB.dmIndex)) { const [a,b]=did.split(':'); if(a===req.user.id||b===req.user.id) ids.add(a===req.user.id?b:a); }
  res.json([...ids].map(id => ({ user: pubUser(DB.users[id]), did: dmId(req.user.id, id) })));
});

/* --- moderation / reports / appeals --- */
const REPORT_CATEGORIES = ['spam','harassment','hate','threat','self-harm','dox','nsfw','scam','phishing','impersonation','underage','violence','copyright','illegal','misinformation','other'];
app.get('/api/moderation/categories', (_req,res)=> res.json(REPORT_CATEGORIES));
app.post('/api/moderation/report', authRequired, limiter('report'), (req,res,next)=>{
  try {
    const data = validate(Schemas.reportCreate, req.body||{});
    const id = uid();
    const r = { id, by:req.user.id, byUsername:req.user.username, ...data, createdAt: now(), status:'open' };
    DB.reports[id] = r; DB.moderationQueue[id] = r; store.save();
    bus.publish(E.REPORT_CREATED, { actor:{ id:req.user.id, username:req.user.username }, target:{ id:data.targetId }, data:{ ...r } });
    bus.emitTo('role:mod', E.REPORT_CREATED, r);
    res.json({ ok:true, id });
  } catch (e) { next(e); }
});
app.get('/api/moderation/queue', authRequired, modOrAdmin, (_req,res)=> res.json(Object.values(DB.moderationQueue)));
app.post('/api/moderation/queue/triage', authRequired, modOrAdmin, (req,res)=>{ const r=DB.moderationQueue[req.body?.id]; if(r) r.triagedAt = now(); store.save(); res.json({ok:true}); });
app.post('/api/moderation/:id/resolve', authRequired, modOrAdmin, (req,res)=>{ const r=DB.reports[req.params.id]; if(!r) return res.status(404).json({error:'not_found'}); r.status='resolved'; r.resolvedBy=req.user.id; r.resolution=String(req.body?.resolution||'').slice(0,500); delete DB.moderationQueue[r.id]; DB.modLog.push({ ts:now(), by:req.user.id, action:'resolve', target:r.id }); store.save(); bus.publish(E.REPORT_RESOLVED,{actor:{id:req.user.id},target:{id:r.id}}); res.json(r); });
app.get('/api/moderation/log', authRequired, modOrAdmin, (_req,res)=> res.json(DB.modLog.slice(-500)));

app.post('/api/appeals', authRequired, (req,res,next)=>{ try { const data=validate(Schemas.appealCreate, req.body||{}); const id=uid(); const a={ id, by:req.user.id, byUsername:req.user.username, ...data, createdAt: now(), status:'open' }; DB.appeals[id]=a; store.save(); bus.publish(E.APPEAL_CREATED,{actor:{id:req.user.id},target:{id:data.targetId},data:{...a}}); res.json({ok:true,id}); } catch (e) { next(e); } });
app.get('/api/appeals', authRequired, modOrAdmin, (_req,res)=> res.json(Object.values(DB.appeals)));
app.post('/api/appeals/:id/resolve', authRequired, modOrAdmin, (req,res)=>{ const a=DB.appeals[req.params.id]; if(!a) return res.status(404).json({error:'not_found'}); a.status=String(req.body?.status||'closed'); a.resolution=String(req.body?.resolution||'').slice(0,500); a.resolvedBy=req.user.id; store.save(); bus.publish(E.APPEAL_RESOLVED,{actor:{id:req.user.id},target:{id:a.id}}); res.json(a); });

/* --- crisis endpoints --- */
app.get('/api/crisis/status', (_req,res)=> res.json({ enabled: crisis.isOn(), state: crisis.state }));
app.post('/api/crisis/enable', authRequired, adminOnly, (req,res,next)=>{ try { const data=validate(Schemas.crisisToggle, req.body||{}); if(!data.enabled) return res.status(400).json({error:'must_be_enable'}); crisis.enable({ actor:req.actor, reason:data.reason, ttlMinutes:data.ttlMinutes||0 }); res.json({ok:true, state: crisis.state}); } catch (e) { next(e); } });
app.post('/api/crisis/disable', authRequired, adminOnly, (req,res,next)=>{ try { const data=validate(Schemas.crisisToggle, req.body||{}); if(data.enabled) return res.status(400).json({error:'must_be_disable'}); crisis.disable({ actor:req.actor, unlockKey: data.unlockKey }); res.json({ok:true, state: crisis.state}); } catch (e) { next(e); } });
app.post('/api/crisis/broadcast', authRequired, adminOnly, (req,res)=>{ const text=String(req.body?.text||'').slice(0,500); const level=String(req.body?.level||'info'); bus.publish(E.EMERGENCY_BROADCAST,{actor:req.actor,data:{text,level}}); io.emit(E.SYSTEM_BROADCAST,{ts:now(),text,level}); res.json({ok:true}); });

/* --- admin actions --- */
const ADMIN_ACTIONS = {};
function regAction(name, fn){ ADMIN_ACTIONS[name] = fn; }

regAction('mod.warn', (actor, p) => { return _modAct(actor, p, 'warn', () => { /* no destructive change */ }); });
regAction('mod.mute', (actor, p) => _modAct(actor, p, 'mute', (target) => { DB.bannedUsers[target.id] = DB.bannedUsers[target.id]; if (target.id) { const until = now() + (parseInt(p.durationMinutes||15,10))*60_000; DB.mutes['__system__'] ||= {}; DB.mutes['__system__'][target.id] = until; bus.publish(E.USER_MUTED,{actor,target:{id:target.id},data:{until}}); } }));
regAction('mod.quarantine', (actor, p) => _modAct(actor, p, 'quarantine', (target) => { if(target) { target.quarantinedUntil = now() + 24*60*60_000; bus.publish(E.USER_QUARANTINED,{actor,target:{id:target.id}}); }}));
regAction('mod.shadow', (actor, p) => _modAct(actor, p, 'shadow', (target) => { if(target) { target.shadowbanned = true; bus.publish(E.USER_SHADOWBANNED,{actor,target:{id:target.id}}); }}));
regAction('mod.ban',  (actor, p) => _modAct(actor, p, 'ban', (target) => { if(target) { DB.bannedUsers[target.id] = { by: actor.id, ts: now(), reason: p.reason||'' }; }}));
regAction('content.delete', (actor, p) => _modAct(actor, p, 'content.delete', (_t, ctx) => {
  if (p.targetType === 'post')   { const x=DB.posts[p.targetId];    if (x) { x.deletedAt=now(); ctx.rollback = ()=>{ x.deletedAt=0; store.save(); }; } }
  if (p.targetType === 'comment'){ const x=DB.comments[p.targetId]; if (x) { x.deletedAt=now(); ctx.rollback = ()=>{ x.deletedAt=0; store.save(); }; } }
  if (p.targetType === 'message'){ const x=DB.messages[p.targetId]; if (x) { x.deletedAt=now(); ctx.rollback = ()=>{ x.deletedAt=0; store.save(); }; } }
}));
regAction('user.verify', (actor, p) => _modAct(actor, p, 'user.verify', (target) => { if (target && !target.verified) { target.verified = true; target.badges = Array.from(new Set([...(target.badges||[]),'verified'])); bus.publish(E.USER_VERIFIED,{actor,target:{id:target.id}}); }}));
regAction('server.lockdown', (actor, p) => { DB.lockdownLog.push({ ts:now(), by:actor.id, reason:p.reason||'', durationMinutes:p.durationMinutes||0 }); bus.publish(E.SERVER_LOCKDOWN,{actor,data:{reason:p.reason||'',durationMinutes:p.durationMinutes||0}}); store.save(); return { ok:true }; });
regAction('server.broadcast', (actor, p) => { const text=String(p.text||'').slice(0,500); const ev = bus.publish(E.SYSTEM_BROADCAST,{actor,data:{text,level:p.level||'info'}}); io.emit(E.SYSTEM_BROADCAST,{ ts:now(), text, level: p.level||'info' }); return { ok:true, evtId: ev?.id }; });
regAction('crisis.enable', (actor, p) => { crisis.enable({ actor, reason:p.reason||'', ttlMinutes: p.ttlMinutes||0 }); return { ok:true, state: crisis.state }; });
regAction('crisis.disable',(actor, p) => { crisis.disable({ actor, unlockKey: p.unlockKey || CFG.crisisUnlockKey }); return { ok:true, state: crisis.state }; });
regAction('admin.tighten', (_actor, _p) => { /* no-op stub: rate-limit profile is already tightened during crisis */ return { ok:true }; });
regAction('rollback', (actor, p) => { const a = DB.adminActions.find(x => x.id === p.id); if (!a || !a.rollbackable) return { ok:false, error:'not_rollbackable' }; try { if (typeof a._rollback === 'function') a._rollback(); a.rolledBackAt = now(); a.rolledBackBy = actor.id; store.save(); return { ok:true }; } catch (e) { return { ok:false, error:e.message }; } });

function _modAct(actor, p, label, doFn){
  const targetUser = p.targetType==='user' ? DB.users[p.targetId] : null;
  const ctx = { rollback: null };
  doFn(targetUser, ctx);
  const id = uid();
  const entry = { id, ts: now(), by: actor.id, action: label, payload: p, rollbackable: !!ctx.rollback, _rollback: ctx.rollback };
  DB.adminActions.push(entry); store.save();
  bus.publish(E.MOD_ACTION_APPLIED, { actor, target:{ id:p.targetId }, data:{ id, action:label, payload:p } });
  return { ok:true, id };
}

app.get('/api/admin/actions', authRequired, modOrAdmin, (req,res)=> res.json(DB.adminActions.slice(-200).map(({ _rollback, ...rest })=> rest)));
app.post('/api/admin/do', authRequired, (req,res,next)=>{
  try {
    if (!isMod(req.user) && !isPrivileged(req.actor) && req.headers['x-admin-bot-key'] !== CFG.adminBotKey) return res.status(403).json({ error:'forbidden' });
    const { name, payload } = validate(Schemas.modAction, req.body||{});
    const fn = ADMIN_ACTIONS[name]; if (!fn) return res.status(404).json({ error:'unknown_action' });
    const result = fn(req.actor, payload || {});
    bus.publish(E.MOD_ACTION_REQUESTED, { actor:req.actor, data:{ name, payload } });
    audit.write({ kind:'admin.action', actor:req.actor.id, name, payload, result });
    res.json(result);
  } catch (e) { next(e); }
});
app.post('/api/admin/broadcast', authRequired, modOrAdmin, (req,res)=>{ const text=String(req.body?.text||'').slice(0,500); const level=String(req.body?.level||'info'); bus.publish(E.SYSTEM_BROADCAST,{actor:req.actor,data:{text,level}}); io.emit(E.SYSTEM_BROADCAST,{ts:now(),text,level}); res.json({ok:true}); });
app.post('/api/admin/notify-mods', authRequired, (req,res)=>{ if(!isMod(req.user) && req.headers['x-admin-bot-key']!==CFG.adminBotKey) return res.status(403).json({error:'forbidden'}); io.to('role:mod').emit(E.SYSTEM_NOTIFICATION, { ts:now(), payload:req.body||{} }); res.json({ok:true}); });
app.post('/api/admin/users/:name/grant-mod', authRequired, adminOnly, (req,res)=>{ const u=getUserByName(req.params.name); if(!u) return res.status(404).json({error:'not_found'}); u.role = ROLES.MOD; u.badges = Array.from(new Set([...(u.badges||[]), 'mod'])); store.save(); res.json(pubUser(u,true)); });
app.post('/api/admin/users/:name/revoke-mod', authRequired, adminOnly, (req,res)=>{ const u=getUserByName(req.params.name); if(!u) return res.status(404).json({error:'not_found'}); u.role = ROLES.USER; u.badges = (u.badges||[]).filter(b=>b!=='mod'); store.save(); res.json(pubUser(u,true)); });
app.get('/api/admin/user-by-id/:id', authRequired, (req,res)=>{ if(!isMod(req.user) && req.headers['x-admin-bot-key']!==CFG.adminBotKey) return res.status(403).json({error:'forbidden'}); const u=DB.users[req.params.id]; if(!u) return res.status(404).json({error:'not_found'}); res.json(pubUser(u,true)); });
app.get('/api/admin/metrics', authRequired, modOrAdmin, (_req,res)=> res.json({ events: bus.metrics, users: Object.keys(DB.users).length, posts: Object.keys(DB.posts).length, messages: Object.keys(DB.messages).length, dms: Object.keys(DB.dms).length, reports: Object.keys(DB.reports).length, crisis: crisis.isOn() }));
app.get('/api/audit/recent', authRequired, modOrAdmin, (_req,res)=>{ try { const dir = CFG.logDir; const files = fs.readdirSync(dir).filter(f=>f.startsWith('audit-')).sort().slice(-2); const out = []; for (const f of files) { const lines = fs.readFileSync(path.join(dir,f),'utf8').trim().split('\n').slice(-200); for (const l of lines) { try { out.push(JSON.parse(l)); } catch {} } } res.json(out.slice(-500)); } catch (e) { res.json([]); } });

/* --- bot management --- */
app.post('/api/admin/bots/create', authRequired, adminBotKeyRequired, async (req,res,next)=>{
  try {
    if (!isAdmin(req.user)) return res.status(403).json({ error:'admin_only' });
    const username = String(req.body?.username||'').trim().toLowerCase();
    const password = String(req.body?.password||'');
    const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes.map(String) : (BOT_DEFAULT_SCOPES[username]||[]);
    if (!username || !password) return res.status(400).json({ error:'missing_fields' });
    if (DB.usersByName[username]) {
      const existing = DB.users[DB.usersByName[username]];
      existing.scopes = scopes; store.save();
      return res.status(409).json({ error:'exists', user: pubUser(existing,true) });
    }
    const id = uid();
    const u = { id, username, usernameLower:username, passwordHash: await passwords.hash(password), role: username === 'adminbot' ? ROLES.ADMINBOT : (username === 'crisisbot' ? ROLES.CRISISBOT : ROLES.BOT), badges:['bot'], scopes, createdAt: now(), isBot:true, verified:true, avatarUrl:null, bio:`bot:${username}` };
    DB.users[id] = u; DB.usersByName[username] = id;
    /* mint a bot token */
    const raw = crypto.randomBytes(24).toString('hex');
    DB.botTokens[sha256(raw)] = { botId: id, scopes, createdAt: now() };
    store.save();
    res.json({ ok:true, user: pubUser(u, true), botToken: raw });
  } catch (e) { next(e); }
});
app.post('/api/bots', authRequired, async (req,res,next)=>{
  try {
    const username = String(req.body?.username||'').trim().toLowerCase();
    const password = String(req.body?.password||crypto.randomBytes(10).toString('hex'));
    if (!username) return res.status(400).json({ error:'missing_username' });
    if (DB.usersByName[username]) return res.status(409).json({ error:'exists' });
    const id = uid();
    const u = { id, username, usernameLower:username, passwordHash: await passwords.hash(password), role: ROLES.BOT, badges:['bot'], scopes:[SCOPES.READ], createdAt: now(), isBot:true, ownerId: req.user.id, verified:false, avatarUrl:null };
    DB.users[id] = u; DB.usersByName[username] = id;
    const raw = crypto.randomBytes(24).toString('hex');
    DB.botTokens[sha256(raw)] = { botId: id, scopes: u.scopes, createdAt: now() };
    DB.bots[id] = { id, ownerId: req.user.id, username }; store.save();
    res.json({ ok:true, bot:DB.bots[id], botToken:raw, password });
  } catch (e) { next(e); }
});
app.get('/api/bots', authRequired, (req,res)=> res.json(Object.values(DB.bots).filter(b => b.ownerId===req.user.id || isAdmin(req.user))));
app.post('/api/bots/:id/regenerate', authRequired, (req,res)=>{
  const b = DB.bots[req.params.id]; if(!b) return res.status(404).json({error:'not_found'});
  if (b.ownerId !== req.user.id && !isAdmin(req.user)) return res.status(403).json({error:'forbidden'});
  for (const [k, rec] of Object.entries(DB.botTokens)) if (rec.botId === b.id) delete DB.botTokens[k];
  const raw = crypto.randomBytes(24).toString('hex');
  DB.botTokens[sha256(raw)] = { botId: b.id, scopes: DB.users[b.id]?.scopes||[], createdAt: now() };
  store.save();
  res.json({ ok:true, botToken: raw });
});
app.post('/api/bot/dm/:username', authRequired, botScope(SCOPES.DM), (req,res,next)=>{
  try {
    const t = getUserByName(req.params.username); if(!t) return res.status(404).json({error:'not_found'});
    const data = validate(Schemas.dmCreate, req.body||{});
    const id = uid(); const did = dmId(req.user.id, t.id);
    const m = { id, did, fromId:req.user.id, toId:t.id, text:data.text, media:[], createdAt: now(), readAt:0, kind:'bot' };
    DB.dms[id]=m; DB.dmIndex[did]=(DB.dmIndex[did]||[]).concat(id); store.save();
    bus.publish(E.DM_CREATED, { actor:{id:req.user.id, username:req.user.username, isBot:true }, target:{id:t.id}, data:{ id, did, text:data.text, kind:'bot' } });
    bus.emitTo('u:'+t.id, E.DM_CREATED, m);
    res.json(m);
  } catch (e) { next(e); }
});
app.get('/api/bot/resolve/:id', authRequired, botScope(SCOPES.READ), (req,res)=>{ const u=DB.users[req.params.id]; if(!u) return res.status(404).json({error:'not_found'}); res.json(pubUser(u,true)); });
app.post('/api/bot/flag', authRequired, (req,res)=>{
  if (!hasScope(req.actor, SCOPES.CONTENT_FLAG) && !hasScope(req.actor, SCOPES.USER_FLAG)) return res.status(403).json({ error:'scope_required' });
  const { targetType, targetId, reason, score=1, evidence=null, by=null } = req.body || {};
  if (!targetType || !targetId) return res.status(400).json({ error:'missing_fields' });
  const sevScore = Math.max(1, Math.min(10, parseInt(score,10) || 1));
  const event = targetType === 'user' ? E.USER_FLAGGED : E.CONTENT_FLAGGED;
  bus.publish(event, { actor:req.actor, target:{ id:targetId }, data:{ targetType, targetId, reason, score:sevScore, evidence, by: by || req.user.username } });
  bus.publish(E.BOT_FLAG, { actor:req.actor, target:{ id:targetId }, data:{ targetType, targetId, reason, score:sevScore, by: by || req.user.username } });
  crisis.noteSecuritySignal();
  res.json({ ok:true });
});

/* --- xp --- */
const xpEngine = new XPEngine({ store, bus });
app.get('/api/xp/me', authRequired, (req,res)=> res.json(xpEngine.get(req.user.id)));
app.get('/api/xp/:userId', authRequired, modOrAdmin, (req,res)=> res.json(xpEngine.get(req.params.userId)));
app.post('/api/xp/award', authRequired, (req,res)=>{
  /* allowed: self via system (not exposed), bots with xp.award scope, admins */
  if (!isAdmin(req.user) && !hasScope(req.actor, SCOPES.XP_AWARD)) return res.status(403).json({ error:'scope_required' });
  const uid_ = String(req.body?.uid||''); const action = String(req.body?.action||'');
  if (!uid_ || !action) return res.status(400).json({ error:'missing' });
  const r = xpEngine.award(uid_, action, { multiplier: parseFloat(req.body?.multiplier||1) });
  res.json({ ok:true, result: r });
});
app.post('/api/xp/booster/redeem', authRequired, (req,res)=>{ res.json(xpEngine.redeemBooster(req.user.id, parseFloat(req.body?.multiplier||2), parseInt(req.body?.minutes||30,10))); });
app.post('/api/xp/streak/shield', authRequired, (req,res)=> res.json(xpEngine.redeemShield(req.user.id)));
app.post('/api/xp/prestige', authRequired, (req,res,next)=>{ try { res.json(xpEngine.prestige(req.user.id)); } catch (e) { next(e); } });
app.get('/api/leaderboards/xp', (_req,res)=> res.json(xpEngine.leaderboard('xp')));
app.get('/api/leaderboards/karma', (_req,res)=> res.json(xpEngine.leaderboard('karma')));
app.get('/api/leaderboards/streak', (_req,res)=> res.json(xpEngine.leaderboard('streak')));
app.get('/api/leaderboards/season', (_req,res)=> res.json(xpEngine.leaderboard('season')));
app.post('/api/users/:name/karma', authRequired, (req,res)=>{ const t=getUserByName(req.params.name); if(!t) return res.status(404).json({error:'not_found'}); if(t.id===req.user.id) return res.status(400).json({error:'no_self_karma'}); const d=Math.max(-5,Math.min(5,parseInt(req.body?.delta||1,10))); res.json({ karma: xpEngine.bumpKarma(t.id, d) }); });
app.post('/api/users/me/title', authRequired, (req,res)=>{ DB.titles[req.user.id] = String(req.body?.title||'').slice(0,40); store.save(); res.json({ title: DB.titles[req.user.id] }); });

/* --- notifications --- */
app.get('/api/notifications', authRequired, (req,res)=> res.json(DB.notifications[req.user.id]||[]));
app.post('/api/notifications/read', authRequired, (req,res)=>{ for (const n of (DB.notifications[req.user.id]||[])) n.read=true; store.save(); res.json({ok:true}); });
app.delete('/api/notifications', authRequired, (req,res)=>{ DB.notifications[req.user.id]=[]; store.save(); res.json({ok:true}); });
app.delete('/api/notifications/:id', authRequired, (req,res)=>{ DB.notifications[req.user.id] = (DB.notifications[req.user.id]||[]).filter(n=>n.id!==req.params.id); store.save(); res.json({ok:true}); });

/* -------------------------------------------------------------------------
 * Error handler
 * -----------------------------------------------------------------------*/
app.use((err, req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) log.error('handler', req.path, err?.message, err?.stack);
  res.status(status).json({ error: err.code || 'error', message: err.message });
});

/* =========================================================================
 * Socket.IO
 * =======================================================================*/
const io = new IOServer(server, {
  cors: { origin: CFG.corsOrigins, credentials: true },
  pingInterval: 20_000, pingTimeout: 25_000,
  maxHttpBufferSize: 2 * 1024 * 1024,
});
bus.attachIO(io);

io.use((socket, next) => {
  /* auth */
  const tok = socket.handshake.auth?.token;
  if (tok) {
    const p = jwtLib.verify(tok, CFG.jwtSecret);
    if (p && DB.users[p.sub]) {
      const u = DB.users[p.sub];
      socket.userId = u.id;
      socket.actor = { id:u.id, username:u.username, role: u.role || ROLES.USER, isBot:!!u.isBot, botName: u.isBot ? u.username : null, scopes: u.scopes || [] };
    }
  }
  const bt = socket.handshake.auth?.botToken;
  if (bt) {
    const rec = DB.botTokens[sha256(bt)];
    if (rec && DB.users[rec.botId]) {
      const u = DB.users[rec.botId];
      socket.userId = u.id;
      socket.actor = { id:u.id, username:u.username, role: u.role === ROLES.ADMINBOT ? ROLES.ADMINBOT : (u.role === ROLES.CRISISBOT ? ROLES.CRISISBOT : ROLES.BOT), isBot:true, botName:u.username, scopes: rec.scopes||[] };
    }
  }
  if (!socket.userId) return next(new Error('unauthorized'));
  next();
});
io.use(crisis.socketUseConnection());

/* per-socket event token bucket */
function makeBucket(){ const cap=RL.NORMAL.socketEvent.max; return { tokens: cap, last: Date.now(), cap, refillMs: RL.NORMAL.socketEvent.windowMs }; }
function spend(b){ const now2=Date.now(); const dt=now2-b.last; b.tokens = Math.min(b.cap, b.tokens + (dt/b.refillMs)*b.cap); b.last = now2; if (b.tokens < 1) return false; b.tokens -= 1; return true; }

io.on('connection', (socket) => {
  socket.bucket = makeBucket();
  /* auto rooms */
  socket.join('u:'+socket.userId);
  socket.join('public');
  if (socket.actor.role === ROLES.MOD || socket.actor.role === ROLES.ADMIN) socket.join('role:mod');
  if (socket.actor.isBot) socket.join('bot:listen');
  if (socket.actor.role === ROLES.ADMIN || socket.actor.role === ROLES.ADMINBOT) socket.join('admin:dash');
  socket.emit('hello', { ok:true, actor: socket.actor, crisis: crisis.isOn() });
  bus.publish(E.BOT_ONLINE, { actor: socket.actor }); /* harmless for users; bots get accurate signal */

  socket.use((packet, next) => {
    const [event] = packet;
    if (!crisis.isSocketEventAllowed(socket, event)) return next(new Error('crisis_event_blocked'));
    if (!spend(socket.bucket)) { bus.publish(E.RATE_LIMITED, { actor:socket.actor, data:{ event, scope:'socket' } }); return next(new Error('rate_limited')); }
    next();
  });

  socket.on('subscribe', ({ rooms } = {}) => {
    if (!Array.isArray(rooms)) return;
    for (const r of rooms.slice(0, 30)) {
      if (typeof r !== 'string' || r.length > 64) continue;
      /* gate sensitive rooms */
      if (r === 'role:mod' && !isMod(DB.users[socket.userId])) continue;
      if (r === 'admin:dash' && !(socket.actor.role===ROLES.ADMIN||socket.actor.role===ROLES.ADMINBOT)) continue;
      if (r === 'bot:listen' && !socket.actor.isBot) continue;
      socket.join(r);
    }
  });
  socket.on('unsubscribe', ({ rooms } = {}) => { if (!Array.isArray(rooms)) return; for (const r of rooms) socket.leave(r); });
  socket.on('chat.typing', ({ channelId } = {}) => { if (typeof channelId === 'string') io.to('ch:'+channelId).emit(E.TYPING, { userId: socket.userId, channelId, ts: now() }); });
  socket.on('ping', () => socket.emit('pong', { ts: now() }));

  /* bots emit standardized events; we re-broadcast only allowed ones */
  socket.on('bot.heartbeat', (payload) => { if (socket.actor.isBot) io.to('admin:dash').emit('bot.heartbeat', payload); });
  socket.on('bot.online', (payload) => { if (socket.actor.isBot) io.to('admin:dash').emit('bot.online', payload); });
  socket.on('bot.offline', (payload) => { if (socket.actor.isBot) io.to('admin:dash').emit('bot.offline', payload); });
  socket.on('bot.metric', (payload) => { if (socket.actor.isBot) io.to('admin:dash').emit('bot.metric', payload); });
  socket.on('bot.audit',  (payload) => { if (socket.actor.isBot) audit.write({ kind:'bot.audit', payload }); });
  socket.on('security.raid.detected', (p)   => { if (socket.actor.isBot) bus.publish(E.ANTI_RAID_TRIGGERED, p); });
  socket.on('security.spam.detected', (p)   => { if (socket.actor.isBot) bus.publish(E.ANTI_SPAM_TRIGGERED, p); });
  socket.on('security.scam.detected', (p)   => { if (socket.actor.isBot) bus.publish(E.ANTI_SCAM_TRIGGERED, p); });
  socket.on('security.dox.detected', (p)    => { if (socket.actor.isBot) bus.publish(E.ANTI_DOX_TRIGGERED, p); });
  socket.on('security.toxicity.detected', (p)=>{ if (socket.actor.isBot) bus.publish(E.TOXICITY_DETECTED, p); });
  socket.on('security.selfharm.detected', (p)=>{ if (socket.actor.isBot) bus.publish(E.SELFHARM_DETECTED, p); });

  socket.on('disconnect', (reason) => {
    bus.publish(E.BOT_OFFLINE, { actor: socket.actor, data:{ reason } });
    /* leave all rooms automatically by socket.io */
  });
});

/* stale-socket reaper (defensive) */
setInterval(() => {
  const cutoff = Date.now() - 120_000;
  for (const [id, s] of io.sockets.sockets) {
    if (s.conn?.transport?.lastPing && s.conn.transport.lastPing < cutoff) { try { s.disconnect(true); } catch {} }
  }
}, 60_000).unref();

/* =========================================================================
 * Boot + graceful shutdown
 * =======================================================================*/
async function boot(){
  await bootstrapAccounts();
  server.listen(CFG.port, CFG.host, () => log.info(`server listening http://${CFG.host}:${CFG.port}`));
}
async function shutdown(sig){
  log.warn('shutdown', sig);
  try { io.close(); } catch {}
  try { store.saveSync(); } catch {}
  try { audit.close(); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (e) => log.error('unhandledRejection', e?.message));
process.on('uncaughtException', (e) => log.error('uncaughtException', e?.message));

boot().catch(e => { log.error('boot fatal', e); process.exit(1); });

module.exports = { app, server, io, bus, crisis, store, xpEngine };