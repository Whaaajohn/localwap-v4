'use strict';
const REQUIRED = ['JWT_SECRET','JWT_REFRESH_SECRET','ADMIN_USER','ADMIN_PASS','BOT_TOKEN_SECRET','CRISIS_UNLOCK_KEY','ADMIN_BOT_KEY'];
const FORBIDDEN_DEFAULTS = {
  JWT_SECRET: ['dev-secret','your-super-secret-jwt-key-change-this-to-something-random','change-me'],
  JWT_REFRESH_SECRET: ['change-me'],
  ADMIN_PASS: ['admin','password','123456'],
  CRISIS_UNLOCK_KEY: ['change-me','unlock'],
  ADMIN_BOT_KEY: ['change-me-admin-bot-key','change-me'],
  BOT_TOKEN_SECRET: ['change-me'],
};
function check(env = process.env){
  const errors = [];
  for (const k of REQUIRED) if (!env[k] || !String(env[k]).trim()) errors.push(`Missing required env: ${k}`);
  for (const [k, bad] of Object.entries(FORBIDDEN_DEFAULTS)) {
    if (env[k] && bad.includes(String(env[k]).trim())) errors.push(`Insecure default for ${k}. Change it.`);
  }
  for (const k of ['JWT_SECRET','JWT_REFRESH_SECRET']) if (env[k] && env[k].length < 24) errors.push(`${k} must be at least 24 chars.`);
  return errors;
}
module.exports = { check };
