'use strict';
const e = (k,d) => parseInt(process.env[k]||String(d),10);
const NORMAL = {
  global:        { windowMs: 60_000, max: e('RATE_GLOBAL_PER_MIN', 600) },
  auth:          { windowMs: 15*60_000, max: e('RATE_AUTH_PER_15M', 30) },
  signup:        { windowMs: 60*60_000, max: e('RATE_SIGNUP_PER_HOUR', 10) },
  follow:        { windowMs: 60*60_000, max: e('FOLLOW_PER_HOUR', 120) },
  followReq:     { windowMs: 60*60_000, max: e('FOLLOW_REQ_PER_HOUR', 60) },
  dm:            { windowMs: 60_000,    max: e('DM_PER_MINUTE', 20) },
  comment:       { windowMs: 60_000,    max: e('COMMENT_PER_MINUTE', 30) },
  report:        { windowMs: 60*60_000, max: e('REPORT_PER_HOUR', 40) },
  post:          { windowMs: 60_000,    max: e('POST_PER_MINUTE', 10) },
  search:        { windowMs: 60_000,    max: e('SEARCH_PER_MINUTE', 120) },
  upload:        { windowMs: 60_000,    max: e('UPLOAD_PER_MINUTE', 20) },
  reaction:      { windowMs: 60_000,    max: e('REACTION_PER_MINUTE', 120) },
  message:       { windowMs: 60_000,    max: e('MSG_PER_MINUTE', 60) },
  socketEvent:   { windowMs: 10_000,    max: e('SOCKET_EVT_PER_10S', 80) },
};
/* Tight crisis profile: ~5% of normal */
function tighten(p){ const out={}; for (const k of Object.keys(p)) out[k] = { windowMs: p[k].windowMs, max: Math.max(1, Math.floor(p[k].max * (parseFloat(process.env.CRISIS_RATE_FACTOR||'0.05')))) }; return out; }
const CRISIS = tighten(NORMAL);
module.exports = { NORMAL, CRISIS };
