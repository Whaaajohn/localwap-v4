'use strict';
require('dotenv').config();
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');

const deps = require('./core/deps');
const { CFG, log, store, audit, bus, crisis } = deps;
const passwords = require('../lib/security/passwords');
const { ROLES } = require('../config/permissions');
const { uid, now, getUserByName, ensureSettings } = require('./core/helpers');
const { attachActorMw } = require('./core/middleware');
const { limiter } = require('./core/limiters');
const { setupSockets } = require('./sockets');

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
      "style-src": ["'self'", "'unsafe-inline'"],
      "connect-src": ["'self'", 'ws:', 'wss:'].concat(CFG.corsOrigins),
      "frame-ancestors": ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  hsts: CFG.prod ? { maxAge: 15552000, includeSubDomains: true } : false,
}));

app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    if (CFG.corsOrigins.includes(origin) || CFG.corsOrigins.includes('*')) return cb(null, true);
    return cb(new Error('CORS blocked: ' + origin), false);
  },
  credentials: true,
}));
app.use(express.json({ limit: CFG.maxUploadMb + 'mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());
app.use('/uploads', express.static(CFG.uploadDir, { maxAge: '7d', dotfiles: 'deny', index: false }));

app.use((req, res, next) => {
  req.rid = crypto.randomBytes(6).toString('hex');
  res.setHeader('X-Request-Id', req.rid);
  next();
});

app.use(attachActorMw);
app.use(crisis.middleware());
app.use(limiter('global'));

/* -------- routes (mount in same order/scope as original server.js) -------- */
app.use(require('./routes/meta'));
app.use(require('./routes/auth'));
app.use(require('./routes/users'));
app.use(require('./routes/follows'));
app.use(require('./routes/blocks'));
app.use(require('./routes/settings'));
app.use(require('./routes/media'));
app.use(require('./routes/posts'));
app.use(require('./routes/comments'));
app.use(require('./routes/search'));
app.use(require('./routes/hashtags'));
app.use(require('./routes/feed'));
app.use(require('./routes/communities'));
app.use(require('./routes/servers'));
app.use(require('./routes/messages'));
app.use(require('./routes/dms'));
app.use(require('./routes/moderation'));
app.use(require('./routes/crisis'));
app.use(require('./routes/admin'));
app.use(require('./routes/bots'));
app.use(require('./routes/xp'));
app.use(require('./routes/notifications'));

/* -------- error handler -------- */
app.use((err, req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) log.error('handler', req.path, err?.message, err?.stack);
  res.status(status).json({ error: err.code || 'error', message: err.message });
});

/* -------- sockets (attach io to deps so admin/crisis routes can reach it) -------- */
const io = setupSockets(server);
deps.io = io;

/* -------- bootstrap admin account -------- */
async function bootstrapAccounts() {
  if (!getUserByName(CFG.adminUser)) {
    const id = uid();
    const u = {
      id, username: CFG.adminUser, usernameLower: CFG.adminUser,
      passwordHash: await passwords.hash(CFG.adminPass),
      role: ROLES.ADMIN, badges: ['admin'], scopes: ['*'], createdAt: now(),
      isBot: false, verified: true, avatarUrl: null, bio: 'system admin',
    };
    deps.DB.users[id] = u; deps.DB.usersByName[u.usernameLower] = id; ensureSettings(id);
    log.info('bootstrapped admin user', u.username);
  }
  store.save();
}

async function boot() {
  await bootstrapAccounts();
  server.listen(CFG.port, CFG.host, () => log.info(`server listening http://${CFG.host}:${CFG.port}`));
}
async function shutdown(sig) {
  log.warn('shutdown', sig);
  try { io.close(); } catch { }
  try { store.saveSync(); } catch { }
  try { audit.close(); } catch { }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (e) => log.error('unhandledRejection', e?.message));
process.on('uncaughtException', (e) => log.error('uncaughtException', e?.message));

boot().catch(e => { log.error('boot fatal', e); process.exit(1); });
