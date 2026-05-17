'use strict';
const path = require('path');
const envCheck = require('../../lib/security/envCheck');
const { ensureDir } = require('../../lib/uploads');

const envErrors = envCheck.check();
if (envErrors.length) {
  console.error('FATAL: insecure / missing env values:');
  for (const e of envErrors) console.error('  - ' + e);
  console.error('Edit your .env (see .env.example) and try again.');
  process.exit(1);
}

const CFG = Object.freeze({
  port: parseInt(process.env.PORT || '4000', 10),
  host: process.env.HOST || '0.0.0.0',
  jwtSecret: process.env.JWT_SECRET,
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET,
  accessTtl: process.env.JWT_ACCESS_TTL || '15m',
  refreshTtl: process.env.JWT_REFRESH_TTL || '30d',
  dataDir: path.resolve(process.env.DATA_DIR || './data'),
  uploadDir: path.resolve(process.env.UPLOAD_DIR || './uploads'),
  logDir: path.resolve(process.env.LOG_DIR || './logs'),
  maxUploadMb: parseInt(process.env.MAX_UPLOAD_MB || '100', 10),
  maxImageMb: parseInt(process.env.MAX_IMAGE_MB || '25', 10),
  maxVideoMb: parseInt(process.env.MAX_VIDEO_MB || '100', 10),
  maxBannerMb: parseInt(process.env.MAX_BANNER_MB || '15', 10),
  adminUser: (process.env.ADMIN_USER || 'admin').toLowerCase(),
  adminPass: process.env.ADMIN_PASS,
  adminBotKey: process.env.ADMIN_BOT_KEY,
  botTokenSecret: process.env.BOT_TOKEN_SECRET,
  crisisUnlockKey: process.env.CRISIS_UNLOCK_KEY,
  cookieDomain: process.env.COOKIE_DOMAIN || '',
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:3000,http://localhost:5173,http://localhost:8080').split(',').map(s => s.trim()).filter(Boolean),
  prod: process.env.NODE_ENV === 'production',
  verifyFollowerThreshold: parseInt(process.env.VERIFY_FOLLOWER_THRESHOLD || '1000', 10),
});

ensureDir(CFG.dataDir); ensureDir(CFG.uploadDir); ensureDir(CFG.logDir);

module.exports = { CFG };
