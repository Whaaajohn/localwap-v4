'use strict';
const { E } = require('../config/events');

const ACTION_XP = {
  'post.created':    parseInt(process.env.XP_POST||'25',10),
  'comment.created': parseInt(process.env.XP_COMMENT||'8',10),
  'post.reacted':    parseInt(process.env.XP_REACT||'2',10),
  'message.created': parseInt(process.env.XP_MSG||'1',10),
  'follow.created':  parseInt(process.env.XP_FOLLOW||'5',10),
  'user.login':      parseInt(process.env.XP_LOGIN||'3',10),
  'report.resolved': parseInt(process.env.XP_REPORT_OK||'10',10),
};
const COOLDOWNS_MS = {
  'post.created':    parseInt(process.env.XP_CD_POST||'30000',10),
  'comment.created': parseInt(process.env.XP_CD_COMMENT||'10000',10),
  'post.reacted':    parseInt(process.env.XP_CD_REACT||'2000',10),
  'message.created': parseInt(process.env.XP_CD_MSG||'1000',10),
  'follow.created':  parseInt(process.env.XP_CD_FOLLOW||'5000',10),
};
const LEVEL_BASE = parseFloat(process.env.XP_LEVEL_BASE||'100');
const LEVEL_GROWTH = parseFloat(process.env.XP_LEVEL_GROWTH||'1.35');

const QUESTS_DAILY = [
  { id:'d_post_1',     title:'Post once today',          action:'post.created',    target:1,  reward:25 },
  { id:'d_comment_5',  title:'Comment 5 times',          action:'comment.created', target:5,  reward:30 },
  { id:'d_react_10',   title:'React to 10 posts',        action:'post.reacted',    target:10, reward:20 },
  { id:'d_msg_25',     title:'Send 25 chat messages',    action:'message.created', target:25, reward:25 },
  { id:'d_login',      title:'Log in today',             action:'user.login',      target:1,  reward:10 },
];
const QUESTS_WEEKLY = [
  { id:'w_post_10',    title:'Post 10 times this week',  action:'post.created',    target:10, reward:200 },
  { id:'w_follow_5',   title:'Make 5 new friends',       action:'follow.created',  target:5,  reward:150 },
  { id:'w_react_100',  title:'React 100 times',          action:'post.reacted',    target:100,reward:200 },
];
const ACHIEVEMENTS = [
  { id:'first_post',  cond: u => (u.counts['post.created']||0) >= 1,   title:'First Post',   xp:50 },
  { id:'centurion',   cond: u => (u.counts['post.created']||0) >= 100, title:'Centurion',    xp:500 },
  { id:'social',      cond: u => (u.counts['follow.created']||0) >= 10,title:'Social',       xp:100 },
  { id:'chatty',      cond: u => (u.counts['message.created']||0) >= 1000, title:'Chatty',   xp:300 },
  { id:'level_10',    cond: u => u.level >= 10,                        title:'Level 10',     xp:200 },
  { id:'level_50',    cond: u => u.level >= 50,                        title:'Level 50',     xp:1500 },
];

class XPEngine {
  constructor({ store, bus }){
    this.store = store; this.bus = bus;
    store.ensure({ xp: {} });
    this.users = store.data.xp;
  }
  _user(uid){
    if (!this.users[uid]) this.users[uid] = {
      xp:0, level:1, nextLevelAt: this._xpForLevel(2),
      streak:{ days:0, lastDayUTC:'', shieldsAvailable:0 },
      counts: {},
      lastActionAt: {},
      quests: { day: this._freshQuests('day'), week: this._freshQuests('week'), dayKey: this._utcDay(), weekKey: this._isoWeek() },
      achievements: {},
      badges: [],
      reputation: 0,
      season: { id: process.env.XP_SEASON || 's1', points: 0 },
      booster: { multiplier:1, until:0 },
      prestige: 0,
    };
    return this.users[uid];
  }
  _utcDay(){ return new Date().toISOString().slice(0,10); }
  _isoWeek(){ const d = new Date(); const y=d.getUTCFullYear(); const onejan = new Date(Date.UTC(y,0,1)); const w = Math.ceil(((d - onejan)/86400000 + onejan.getUTCDay()+1)/7); return `${y}-W${w}`; }
  _freshQuests(scope){
    const src = scope==='day' ? QUESTS_DAILY : QUESTS_WEEKLY;
    const out = {};
    for (const q of src) out[q.id] = { progress:0, completed:false, target:q.target, reward:q.reward, action:q.action, title:q.title };
    return out;
  }
  _xpForLevel(level){ return Math.floor(LEVEL_BASE * Math.pow(LEVEL_GROWTH, level-1)); }
  _rotateQuests(u){
    const day = this._utcDay(); const week = this._isoWeek();
    if (u.quests.dayKey !== day)  { u.quests.day = this._freshQuests('day'); u.quests.dayKey = day; }
    if (u.quests.weekKey !== week){ u.quests.week = this._freshQuests('week'); u.quests.weekKey = week; }
  }
  _bumpStreak(u){
    const today = this._utcDay();
    if (u.streak.lastDayUTC === today) return;
    const last = u.streak.lastDayUTC;
    const yesterday = new Date(Date.now()-86400000).toISOString().slice(0,10);
    if (last === yesterday) { u.streak.days += 1; this.bus.publish(E.STREAK_INCREMENTED, { actor:{ id: u._uid }, data:{ days:u.streak.days } }); }
    else if (last && last !== '') {
      if (u.streak.shieldsAvailable > 0) { u.streak.shieldsAvailable -= 1; }
      else { if (u.streak.days>0) this.bus.publish(E.STREAK_BROKEN, { actor:{ id: u._uid }, data:{ wasDays:u.streak.days } }); u.streak.days = 1; }
    } else u.streak.days = 1;
    u.streak.lastDayUTC = today;
  }
  award(uid, action, opts={}){
    const baseXp = ACTION_XP[action] ?? 0;
    if (baseXp <= 0 && !opts.amount) return null;
    const u = this._user(uid); u._uid = uid;
    const now = Date.now();
    const cd = COOLDOWNS_MS[action] || 0;
    const last = u.lastActionAt[action] || 0;
    if (cd && (now - last) < cd && !opts.bypassCooldown) {
      this.bus.publish('xp.cooldown', { actor:{ id:uid }, data:{ action, retryMs: cd-(now-last) } });
      return null;
    }
    u.lastActionAt[action] = now;
    u.counts[action] = (u.counts[action]||0) + 1;
    const mul = (u.booster.until > now ? u.booster.multiplier : 1) * (opts.multiplier||1);
    const amount = Math.max(1, Math.floor((opts.amount ?? baseXp) * mul));
    u.xp += amount; u.season.points += amount;
    this._bumpStreak(u);
    /* level ups */
    while (u.xp >= u.nextLevelAt) {
      u.level += 1;
      u.nextLevelAt = u.xp + this._xpForLevel(u.level+1);
      this.bus.publish(E.XP_LEVELED_UP, { actor:{ id:uid }, data:{ level:u.level } });
    }
    /* quest progress */
    this._rotateQuests(u);
    for (const scope of ['day','week']) {
      for (const [qid, q] of Object.entries(u.quests[scope])) {
        if (q.action !== action || q.completed) continue;
        q.progress = Math.min(q.target, q.progress + 1);
        this.bus.publish(E.QUEST_PROGRESS, { actor:{ id:uid }, data:{ qid, scope, progress:q.progress, target:q.target } });
        if (q.progress >= q.target) { q.completed = true; u.xp += q.reward; this.bus.publish(E.QUEST_COMPLETED, { actor:{ id:uid }, data:{ qid, reward:q.reward } }); }
      }
    }
    /* achievements */
    for (const a of ACHIEVEMENTS) {
      if (!u.achievements[a.id] && a.cond(u)) {
        u.achievements[a.id] = Date.now();
        u.xp += a.xp;
        this.bus.publish(E.ACHIEVEMENT_UNLOCKED, { actor:{ id:uid }, data:{ id:a.id, title:a.title, xp:a.xp } });
      }
    }
    this.bus.publish(E.XP_AWARDED, { actor:{ id:uid }, data:{ action, amount, total:u.xp, level:u.level } });
    this.store.save();
    return { amount, total:u.xp, level:u.level };
  }
  redeemBooster(uid, multiplier=2, minutes=30){
    const u = this._user(uid);
    u.booster = { multiplier: Math.min(5, Math.max(1, multiplier)), until: Date.now() + minutes*60_000 };
    this.store.save(); return u.booster;
  }
  redeemShield(uid){
    const u = this._user(uid); u.streak.shieldsAvailable += 1;
    this.store.save(); return u.streak;
  }
  prestige(uid){
    const u = this._user(uid);
    if (u.level < 50) { const e = new Error('Need level 50'); e.status=400; throw e; }
    u.prestige += 1; u.level = 1; u.xp = 0; u.nextLevelAt = this._xpForLevel(2);
    this.store.save(); return { prestige:u.prestige };
  }
  bumpKarma(uid, delta){ const u = this._user(uid); u.reputation += Math.max(-50, Math.min(50, delta|0)); this.bus.publish(E.REPUTATION_CHANGED, { actor:{id:uid}, data:{ reputation:u.reputation } }); this.store.save(); return u.reputation; }
  get(uid){ return this._user(uid); }
  leaderboard(kind='xp', limit=50){
    const arr = Object.entries(this.users).map(([uid, u]) => ({ uid, xp:u.xp, level:u.level, streak:u.streak.days, karma:u.reputation, season:u.season.points }));
    const key = kind === 'karma' ? 'karma' : (kind === 'streak' ? 'streak' : (kind === 'season' ? 'season' : 'xp'));
    return arr.sort((a,b)=> b[key] - a[key]).slice(0, limit);
  }
}
module.exports = { XPEngine, ACTION_XP, COOLDOWNS_MS };
