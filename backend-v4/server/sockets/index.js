'use strict';
const { Server: IOServer } = require('socket.io');
const jwtLib = require('../../lib/security/jwt');
const { ROLES } = require('../../config/permissions');
const { E } = require('../../config/events');
const deps = require('../core/deps');
const { CFG, DB, bus, crisis, audit } = deps;
const { sha256, now, isMod } = require('../core/helpers');
const { RL } = require('../core/limiters');

function setupSockets(server) {
  const io = new IOServer(server, {
    cors: { origin: CFG.corsOrigins, credentials: true },
    pingInterval: 20_000, pingTimeout: 25_000,
    maxHttpBufferSize: 2 * 1024 * 1024,
  });
  bus.attachIO(io);

  io.use((socket, next) => {
    const tok = socket.handshake.auth?.token;
    if (tok) {
      const p = jwtLib.verify(tok, CFG.jwtSecret);
      if (p && DB.users[p.sub]) {
        const u = DB.users[p.sub];
        socket.userId = u.id;
        socket.actor = { id: u.id, username: u.username, role: u.role || ROLES.USER, isBot: !!u.isBot, botName: u.isBot ? u.username : null, scopes: u.scopes || [] };
      }
    }
    const bt = socket.handshake.auth?.botToken;
    if (bt) {
      const rec = DB.botTokens[sha256(bt)];
      if (rec && DB.users[rec.botId]) {
        const u = DB.users[rec.botId];
        socket.userId = u.id;
        socket.actor = { id: u.id, username: u.username, role: u.role === ROLES.ADMINBOT ? ROLES.ADMINBOT : (u.role === ROLES.CRISISBOT ? ROLES.CRISISBOT : ROLES.BOT), isBot: true, botName: u.username, scopes: rec.scopes || [] };
      }
    }
    if (!socket.userId) return next(new Error('unauthorized'));
    next();
  });
  io.use(crisis.socketUseConnection());

  function makeBucket() { const cap = RL.NORMAL.socketEvent.max; return { tokens: cap, last: Date.now(), cap, refillMs: RL.NORMAL.socketEvent.windowMs }; }
  function spend(b) { const now2 = Date.now(); const dt = now2 - b.last; b.tokens = Math.min(b.cap, b.tokens + (dt / b.refillMs) * b.cap); b.last = now2; if (b.tokens < 1) return false; b.tokens -= 1; return true; }

  io.on('connection', (socket) => {
    socket.bucket = makeBucket();
    socket.join('u:' + socket.userId);
    socket.join('public');
    if (socket.actor.role === ROLES.MOD || socket.actor.role === ROLES.ADMIN) socket.join('role:mod');
    if (socket.actor.isBot) socket.join('bot:listen');
    if (socket.actor.role === ROLES.ADMIN || socket.actor.role === ROLES.ADMINBOT) socket.join('admin:dash');
    socket.emit('hello', { ok: true, actor: socket.actor, crisis: crisis.isOn() });
    bus.publish(E.BOT_ONLINE, { actor: socket.actor });

    socket.use((packet, next) => {
      const [event] = packet;
      if (!crisis.isSocketEventAllowed(socket, event)) return next(new Error('crisis_event_blocked'));
      if (!spend(socket.bucket)) { bus.publish(E.RATE_LIMITED, { actor: socket.actor, data: { event, scope: 'socket' } }); return next(new Error('rate_limited')); }
      next();
    });

    socket.on('subscribe', ({ rooms } = {}) => {
      if (!Array.isArray(rooms)) return;
      for (const r of rooms.slice(0, 30)) {
        if (typeof r !== 'string' || r.length > 64) continue;
        if (r === 'role:mod' && !isMod(DB.users[socket.userId])) continue;
        if (r === 'admin:dash' && !(socket.actor.role === ROLES.ADMIN || socket.actor.role === ROLES.ADMINBOT)) continue;
        if (r === 'bot:listen' && !socket.actor.isBot) continue;
        socket.join(r);
      }
    });
    socket.on('unsubscribe', ({ rooms } = {}) => { if (!Array.isArray(rooms)) return; for (const r of rooms) socket.leave(r); });
    socket.on('chat.typing', ({ channelId } = {}) => { if (typeof channelId === 'string') io.to('ch:' + channelId).emit(E.TYPING, { userId: socket.userId, channelId, ts: now() }); });
    socket.on('ping', () => socket.emit('pong', { ts: now() }));

    socket.on('bot.heartbeat', (payload) => { if (socket.actor.isBot) io.to('admin:dash').emit('bot.heartbeat', payload); });
    socket.on('bot.online', (payload) => { if (socket.actor.isBot) io.to('admin:dash').emit('bot.online', payload); });
    socket.on('bot.offline', (payload) => { if (socket.actor.isBot) io.to('admin:dash').emit('bot.offline', payload); });
    socket.on('bot.metric', (payload) => { if (socket.actor.isBot) io.to('admin:dash').emit('bot.metric', payload); });
    socket.on('bot.audit', (payload) => { if (socket.actor.isBot) audit.write({ kind: 'bot.audit', payload }); });
    socket.on('security.raid.detected', (p) => { if (socket.actor.isBot) bus.publish(E.ANTI_RAID_TRIGGERED, p); });
    socket.on('security.spam.detected', (p) => { if (socket.actor.isBot) bus.publish(E.ANTI_SPAM_TRIGGERED, p); });
    socket.on('security.scam.detected', (p) => { if (socket.actor.isBot) bus.publish(E.ANTI_SCAM_TRIGGERED, p); });
    socket.on('security.dox.detected', (p) => { if (socket.actor.isBot) bus.publish(E.ANTI_DOX_TRIGGERED, p); });
    socket.on('security.toxicity.detected', (p) => { if (socket.actor.isBot) bus.publish(E.TOXICITY_DETECTED, p); });
    socket.on('security.selfharm.detected', (p) => { if (socket.actor.isBot) bus.publish(E.SELFHARM_DETECTED, p); });

    socket.on('disconnect', (reason) => {
      bus.publish(E.BOT_OFFLINE, { actor: socket.actor, data: { reason } });
    });
  });

  setInterval(() => {
    const cutoff = Date.now() - 120_000;
    for (const [_id, s] of io.sockets.sockets) {
      if (s.conn?.transport?.lastPing && s.conn.transport.lastPing < cutoff) { try { s.disconnect(true); } catch { } }
    }
  }, 60_000).unref();

  return io;
}

module.exports = { setupSockets };
