
'use strict';
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const log = require('./lib/logger').make('bot-engine');
const { BOT_DEFAULT_SCOPES } = require('./config/permissions');

let fetchFn = global.fetch; if (!fetchFn) { try { fetchFn = require('node-fetch'); } catch {} }

const HOST = (process.env.HOST === '0.0.0.0') ? 'localhost' : (process.env.HOST || 'localhost');
const PORT = process.env.PORT || 4000;
const SERVER = process.env.BOT_SERVER_URL || `http://${HOST}:${PORT}`;
const ADMIN_BOT_KEY = process.env.ADMIN_BOT_KEY;
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASS;

if (!ADMIN_BOT_KEY || !ADMIN_PASS) { log.error('ADMIN_BOT_KEY and ADMIN_PASS required'); process.exit(1); }

const BOT_DEFS = [
  // [name, requirePath, optional opts]
  ['guardbot',        './bots/core/guardbot'],
  ['adminbot',        './bots/core/adminbot'],
  ['backupadminbot',  './bots/core/backupadminbot'],
  ['auditbot',        './bots/core/auditbot',        { auditDir: process.env.AUDIT_DIR || './logs' }],
  ['modbot',          './bots/moderation/modbot'],
  ['toxicitybot',     './bots/moderation/toxicitybot'],
  ['selfharmbot',     './bots/moderation/selfharmbot'],
  ['shadowmodbot',    './bots/moderation/shadowmodbot'],
  ['scambot',         './bots/security/scambot'],
  ['doxbot',          './bots/security/doxbot'],
  ['verificationbot', './bots/security/verificationbot'],
  ['raidbot',         './bots/raid/raidbot'],
  ['antiraidbot',     './bots/raid/antiraidbot'],
  ['lockdownbot',     './bots/raid/lockdownbot'],
  ['spambot',         './bots/automod/spambot'],
  ['reportbot',       './bots/automod/reportbot'],
  ['welcomebot',      './bots/social/welcomebot'],
  ['ticketbot',       './bots/utility/ticketbot'],
  ['appealsbot',      './bots/utility/appealsbot'],
  ['analyticsbot',    './bots/analytics/analyticsbot', { analyticsDir: process.env.ANALYTICS_DIR || './analytics' }],
  ['crisisbot',       './bots/admin/crisisbot'],
  ['eventbot',        './bots/admin/eventbot'],
  ['xpbot',           './bots/xp/xpbot'],
  ['questbot',        './bots/xp/questbot'],
];

async function http(method, p, body, headers={}){
  const r = await fetchFn(SERVER + p, { method, headers: { 'Content-Type':'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const txt = await r.text(); const j = txt ? (()=>{ try { return JSON.parse(txt); } catch { return { raw:txt }; } })() : {};
  if (!r.ok) { const e = new Error('HTTP '+r.status); e.body = j; e.status = r.status; throw e; }
  return j;
}

async function waitForServer(){
  for (let i=0;i<60;i++){
    try { const h = await http('GET','/api/health'); if (h?.ok) return; } catch {}
    await new Promise(r=>setTimeout(r, 1000));
  }
  throw new Error(`Server unreachable: ${SERVER}`);
}

async function adminLogin(){
  const r = await http('POST','/api/auth/login', { username: ADMIN_USER, password: ADMIN_PASS });
  if (!r.accessToken) throw new Error('Admin login failed');
  return r.accessToken;
}

async function ensureBot(adminToken, name, scopes){
  const password = process.env[`BOT_${name.toUpperCase()}_PASS`] || process.env.BOT_PASS_DEFAULT || `bot-${name}-${process.env.JWT_SECRET?.slice(0,8)||'pw'}`;
  try {
    return await http('POST','/api/admin/bots/create',
      { username:name, password, scopes },
      { Authorization:'Bearer '+adminToken, 'X-Admin-Bot-Key': ADMIN_BOT_KEY });
  } catch (e) {
    if (e.status === 409) return { ok:true, exists:true, password };
    throw e;
  }
}

async function main(){
  log.info(`bot engine starting; server=${SERVER}`);
  await waitForServer();
  const adminToken = await adminLogin();
  log.info('admin token acquired');

  const instances = [];
  for (const [name, modPath, opts] of BOT_DEFS) {
    try {
      const Cls = require(modPath);
      const scopes = BOT_DEFAULT_SCOPES[name] || [];
      const ensured = await ensureBot(adminToken, name, scopes);
      const password = process.env[`BOT_${name.toUpperCase()}_PASS`] || process.env.BOT_PASS_DEFAULT || `bot-${name}-${process.env.JWT_SECRET?.slice(0,8)||'pw'}`;
      const bot = new Cls({ name, scopes, server:SERVER, adminBotKey:ADMIN_BOT_KEY, options: opts || {} });
      await bot.login(password);
      await bot.connect();
      instances.push(bot);
      log.info(`✓ ${name} online`);
    } catch (e) {
      log.error(`✗ ${name} failed:`, e?.message, e?.body || '');
    }
  }
  log.info(`bot engine ready. ${instances.length}/${BOT_DEFS.length} bots online.`);

  const shutdown = async (sig) => {
    log.warn('shutdown', sig);
    for (const b of instances) { try { await b.stop(); } catch {} }
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (e) => log.error('unhandledRejection', e?.message));
  process.on('uncaughtException', (e) => log.error('uncaughtException', e?.message));
}

main().catch(e => { log.error('engine fatal', e); process.exit(1); });
