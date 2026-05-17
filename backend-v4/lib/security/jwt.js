'use strict';
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

function newJti(){ return crypto.randomBytes(16).toString('hex'); }

function signAccess(user, secret, ttl='15m'){
  return jwt.sign(
    { sub: user.id, u: user.username, role: user.role || 'user', isBot: !!user.isBot, scopes: user.scopes||[] },
    secret, { expiresIn: ttl, jwtid: newJti() }
  );
}
function signRefresh(user, secret, ttl='30d', family){
  const fam = family || newJti();
  const jti = newJti();

  const tok = jwt.sign(
    { sub: user.id, fam, t:'refresh' },
    secret,
    { expiresIn: ttl, jwtid: jti }
  );

  return { token: tok, jti, family: fam };
}
function verify(token, secret){
  try { return jwt.verify(token, secret); } catch { return null; }
}
module.exports = { signAccess, signRefresh, verify, newJti };
