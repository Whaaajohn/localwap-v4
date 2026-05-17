'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* MIME magic-byte sniffer for the formats we actually allow. */
const SIGS = [
  { mime:'image/jpeg', ext:'jpg', test: b => b[0]===0xFF && b[1]===0xD8 && b[2]===0xFF },
  { mime:'image/png',  ext:'png', test: b => b[0]===0x89 && b[1]===0x50 && b[2]===0x4E && b[3]===0x47 },
  { mime:'image/gif',  ext:'gif', test: b => b[0]===0x47 && b[1]===0x49 && b[2]===0x46 },
  { mime:'image/webp', ext:'webp',test: b => b[0]===0x52 && b[1]===0x49 && b[2]===0x46 && b[3]===0x46 && b[8]===0x57 && b[9]===0x45 && b[10]===0x42 && b[11]===0x50 },
  { mime:'video/mp4',  ext:'mp4', test: b => b[4]===0x66 && b[5]===0x74 && b[6]===0x79 && b[7]===0x70 },
  { mime:'video/webm', ext:'webm',test: b => b[0]===0x1A && b[1]===0x45 && b[2]===0xDF && b[3]===0xA3 },
];
function sniff(buf){
  for (const s of SIGS) { try { if (s.test(buf)) return s; } catch {} }
  return null;
}
function safeName(orig){
  const base = path.basename(orig||'file').replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,80);
  return crypto.randomBytes(8).toString('hex') + '_' + base;
}
function ensureDir(p){ fs.mkdirSync(p, { recursive: true }); }
function classify(mime){
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  return 'file';
}
module.exports = { sniff, safeName, ensureDir, classify };
