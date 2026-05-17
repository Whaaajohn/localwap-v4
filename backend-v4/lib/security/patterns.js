'use strict';
/* Compiled regex packs for content scanning. Centralized so bots and routes share. */
const URL_RX = /https?:\/\/[^\s<>")']+/gi;
const PHISH_HOSTS = new Set((process.env.SEC_PHISH_HOSTS||'bit.ly,tinyurl.com,grabify.link,iplogger.org,goo.gl,t.co,is.gd,ow.ly,buff.ly').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean));
const SCAM_PHRASES = (process.env.SEC_SCAM_PHRASES||'free crypto,airdrop,seed phrase,connect wallet,nitro free,free nitro,giveaway dm,double your eth,private key,recovery phrase').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
const HATE_PHRASES = (process.env.SEC_HATE_PHRASES||'kill yourself,kys,heil,lynch,genocide').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
const THREAT_PHRASES = (process.env.SEC_THREAT_PHRASES||'i will kill you,i will hurt you,doxx you,swat you,beat you up').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
const SELFHARM_PHRASES = (process.env.SEC_SELFHARM_PHRASES||'i want to die,kill myself,end my life,suicide,cut myself,no reason to live').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
const BANNED_WORDS = (process.env.SEC_BANNED_WORDS||'fuck,shit,bitch,asshole,dick,cunt').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
const DOX_RX = [
  /\b\d{3}-\d{2}-\d{4}\b/g,                          // SSN
  /\b\d{3,5}\s+[A-Z][a-z]+\s+(St|Ave|Rd|Blvd|Lane|Ln|Drive|Dr)\b/gi,  // address
  /\b\+?\d{1,3}[\s-]?\(?\d{2,4}\)?[\s-]?\d{3,4}[\s-]?\d{3,4}\b/g,    // phone
  /\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/g,        // credit card-ish
];
const INVITE_RX = /\b(discord\.gg|discord\.com\/invite)\/[\w-]+/gi;

function scanText(text=''){
  const t = String(text||'').toLowerCase();
  const findings = { phish:[], scam:[], hate:[], threat:[], selfharm:[], banned:[], dox:[], invites:[], urls:[] };
  const urls = (text||'').match(URL_RX) || [];
  findings.urls = urls;
  for (const u of urls){
    try {
      const host = new URL(u).hostname.toLowerCase();
      if (PHISH_HOSTS.has(host)) findings.phish.push(host);
    } catch {}
  }
  for (const p of SCAM_PHRASES) if (t.includes(p)) findings.scam.push(p);
  for (const p of HATE_PHRASES) if (t.includes(p)) findings.hate.push(p);
  for (const p of THREAT_PHRASES) if (t.includes(p)) findings.threat.push(p);
  for (const p of SELFHARM_PHRASES) if (t.includes(p)) findings.selfharm.push(p);
  for (const w of BANNED_WORDS) if (new RegExp(`\\b${w}\\b`,'i').test(t)) findings.banned.push(w);
  for (const rx of DOX_RX){ const m = (text||'').match(rx); if (m) findings.dox.push(...m); }
  const inv = (text||'').match(INVITE_RX) || []; findings.invites = inv;
  return findings;
}
function severity(findings){
  let s = 0;
  if (findings.phish.length) s += 4;
  if (findings.scam.length) s += 3;
  if (findings.hate.length) s += 4;
  if (findings.threat.length) s += 5;
  if (findings.selfharm.length) s += 3;
  if (findings.dox.length) s += 5;
  if (findings.banned.length) s += 1;
  if (findings.invites.length > 2) s += 2;
  return s;
}
module.exports = { scanText, severity, PHISH_HOSTS, SCAM_PHRASES, HATE_PHRASES, THREAT_PHRASES, SELFHARM_PHRASES, BANNED_WORDS, INVITE_RX };
