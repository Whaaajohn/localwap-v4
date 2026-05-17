'use strict';
const rateLimit = require('express-rate-limit');
const RL = require('../../config/ratelimits');
const deps = require('./deps');
const { crisis } = deps;

const limiterCaches = { normal: {}, crisis: {} };

function buildLimiter(name, def) {
  return rateLimit({
    windowMs: def.windowMs,
    max: def.max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => (req.user?.id || req.ip),
    handler: (req, res) => { res.status(429).json({ error: 'rate_limited', name }); },
  });
}
for (const [name, def] of Object.entries(RL.NORMAL)) limiterCaches.normal[name] = buildLimiter(name, def);
for (const [name, def] of Object.entries(RL.CRISIS)) limiterCaches.crisis[name] = buildLimiter(name, def);

function limiter(name) {
  return (req, res, next) => {
    const cache = crisis.isOn() ? limiterCaches.crisis : limiterCaches.normal;
    const mw = cache[name] || cache.global;
    return mw(req, res, next);
  };
}

module.exports = { limiter, limiterCaches, RL };
