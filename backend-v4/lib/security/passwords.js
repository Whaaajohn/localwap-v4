'use strict';
const bcrypt = require('bcryptjs');
const ROUNDS = parseInt(process.env.BCRYPT_ROUNDS || '11', 10);
async function hash(pw){ return bcrypt.hash(pw, ROUNDS); }
async function compare(pw, hashed){ try { return await bcrypt.compare(pw, hashed); } catch { return false; } }
function strong(pw){
  if (typeof pw !== 'string' || pw.length < 8) return false;
  if (pw.length > 200) return false;
  let score = 0;
  if (/[a-z]/.test(pw)) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^a-zA-Z0-9]/.test(pw)) score++;
  return score >= 3;
}
module.exports = { hash, compare, strong };
