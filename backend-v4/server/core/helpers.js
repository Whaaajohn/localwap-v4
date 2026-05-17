'use strict';
const crypto = require('crypto');
const { ROLES } = require('../../config/permissions');
const deps = require('./deps');
const { DB } = deps;

const uid = () => crypto.randomBytes(8).toString('hex');
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const now = () => Date.now();
const lower = (s) => String(s || '').toLowerCase();

function pubUser(u, includePrivate = false) {
  if (!u) return null;
  const o = {
    id: u.id, username: u.username, usernameLower: u.usernameLower, createdAt: u.createdAt,
    avatarUrl: u.avatarUrl, bio: u.bio, badges: u.badges || [], isBot: !!u.isBot,
    private: !!u.private, verified: !!u.verified,
    followersCount: Object.values(DB.follows).filter(f => f.followingId === u.id).length,
    followingCount: Object.values(DB.follows).filter(f => f.followerId === u.id).length,
  };
  if (includePrivate) { o.email = u.email || null; o.role = u.role; o.scopes = u.scopes || []; }
  return o;
}
function getUserByName(name) { const id = DB.usersByName[lower(name)]; return id ? DB.users[id] : null; }
function isAdmin(u) { return !!u && u.role === ROLES.ADMIN; }
function isMod(u) { return !!u && (u.role === ROLES.ADMIN || u.role === ROLES.MOD); }

function ensureSettings(userId) {
  if (!DB.settings[userId]) DB.settings[userId] = {
    privacy: 'public', dmFromStrangers: true, mentionRateLimit: true, allowFollowRequests: true,
    notifications: { mentions: true, follows: true, dms: true, reactions: true, replies: true, system: true },
    theme: 'system', language: 'en', timezone: 'UTC', nsfw: false,
    autoplay: true, sounds: true, accessibility: { reducedMotion: false, highContrast: false },
    digest: 'weekly', email: { marketing: false, security: true, summaries: true },
  };
  return DB.settings[userId];
}

function dmId(a, b) { return [a, b].sort().join(':'); }

module.exports = { uid, sha256, now, lower, pubUser, getUserByName, isAdmin, isMod, ensureSettings, dmId };
