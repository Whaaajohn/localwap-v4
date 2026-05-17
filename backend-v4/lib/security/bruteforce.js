'use strict';
class BruteForce {
  constructor({ windowMs=15*60_000, max=10, lockoutMs=30*60_000 } = {}){
    this.windowMs = windowMs; this.max = max; this.lockoutMs = lockoutMs;
    this.attempts = new Map(); // key -> { fails:[ts], lockedUntil }
  }
  _key(id, ip){ return `${id||'_'}|${ip||'_'}`; }
  check(id, ip){
    const k = this._key(id,ip);
    const r = this.attempts.get(k);
    const now = Date.now();
    if (r?.lockedUntil && r.lockedUntil > now) return { blocked:true, retryMs: r.lockedUntil-now };
    return { blocked:false };
  }
  fail(id, ip){
    const k = this._key(id,ip);
    const now = Date.now();
    const r = this.attempts.get(k) || { fails:[], lockedUntil:0 };
    r.fails = r.fails.filter(t => now - t < this.windowMs);
    r.fails.push(now);
    if (r.fails.length >= this.max) { r.lockedUntil = now + this.lockoutMs; r.fails = []; }
    this.attempts.set(k, r);
    return r;
  }
  succeed(id, ip){ this.attempts.delete(this._key(id,ip)); }
}
module.exports = { BruteForce };
