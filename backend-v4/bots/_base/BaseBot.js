'use strict';
const { io: ioClient } = require('socket.io-client');
let fetchFn = global.fetch;
if (!fetchFn) { try { fetchFn = require('node-fetch'); } catch {} }
const { make } = require('../../lib/logger');

class BaseBot {
  constructor({ name, scopes=[], server, adminBotKey=null, options={} }){
    this.name = name;
    this.scopes = scopes;
    this.server = server.replace(/\/+$/,'');
    this.adminBotKey = adminBotKey;
    this.options = Object.assign({
      heartbeatMs: 15_000,
      reconnectMaxMs: 30_000,
      cooldownDefaultMs: 5_000,
      requestTimeoutMs: 10_000,
      retries: 3,
    }, options);
    this.log = make(`bot:${name}`);
    this.token = null;       // user JWT for the bot account
    this.botToken = null;    // bot scoped token (X-Bot-Token)
    this.socket = null;
    this.cooldowns = new Map();
    this.metrics = { events:0, actions:0, errors:0, flags:0, lastEventTs:0 };
    this.confidence = 0;     // 0..1 rolling
    this.shutdownHandlers = [];
    this._stopping = false;
    this._heartbeatTimer = null;
  }
  /* ---- registration / login ---- */
  async register(adminToken, password){
    /* admin creates the bot user account */
    const r = await this._http('POST','/api/admin/bots/create', { username:this.name, password, scopes:this.scopes }, { token: adminToken });
    if (r.botToken) this.botToken = r.botToken;
    return r;
  }
  async login(password){
    const r = await this._http('POST','/api/auth/login', { username:this.name, password });
    if (!r?.accessToken) throw new Error(`bot ${this.name} login failed: ${JSON.stringify(r)}`);
    this.token = r.accessToken;
    if (r.botToken) this.botToken = r.botToken;
    return r;
  }
  /* ---- socket ---- */
  async connect(){
    if (this._stopping) return;
    if (!this.token) throw new Error('Must login() before connect()');
    const auth = { token: this.token };
    if (this.botToken) auth.botToken = this.botToken;
    this.socket = ioClient(this.server, {
      auth,
      reconnection: true,
      reconnectionDelayMax: this.options.reconnectMaxMs,
      transports: ['websocket','polling'],
    });
    this.socket.on('connect', () => { this.log.info('socket connected', this.socket.id); this._joinRooms(); this._startHeartbeat(); this.emitEvent('bot.online', { name:this.name, scopes:this.scopes }); });
    this.socket.on('disconnect', (r) => { this.log.warn('socket disconnect', r); this._stopHeartbeat(); });
    this.socket.on('connect_error', (e) => { this.log.error('socket connect_error', e?.message); this.metrics.errors++; });
    this.socket.onAny((event, payload) => { this.metrics.events++; this.metrics.lastEventTs = Date.now(); try { this._dispatch(event, payload); } catch (e) { this.metrics.errors++; this.log.error('handler error', event, e?.message); } });
    return new Promise((resolve) => { this.socket.once('connect', resolve); });
  }
  _joinRooms(){ this.socket.emit('subscribe', { rooms: ['bot:listen', 'admin:dash'].concat(this.options.rooms||[]) }); }
  _startHeartbeat(){
    this._stopHeartbeat();
    const hb = () => { this.emitEvent('bot.heartbeat', { name:this.name, ts:Date.now(), metrics:this.metrics, confidence:this.confidence }); };
    hb();
    this._heartbeatTimer = setInterval(hb, this.options.heartbeatMs).unref?.();
  }
  _stopHeartbeat(){ if (this._heartbeatTimer) { clearInterval(this._heartbeatTimer); this._heartbeatTimer = null; } }
  emitEvent(type, data){
    if (!this.socket || !this.socket.connected) return;
    try { this.socket.emit(type, { type, ts:Date.now(), actor:{ id:this.name, role:'bot', isBot:true, botName:this.name, scopes:this.scopes }, data }); } catch (e) { this.metrics.errors++; }
  }
  /* override in subclasses: list events to handle */
  listenEvents(){ return []; }
  async onEvent(event, payload){ /* override */ }
  _dispatch(event, payload){
    if (event === 'connect' || event === 'disconnect') return;
    const list = this.listenEvents();
    if (list.length && !list.includes(event) && !list.includes('*')) return;
    Promise.resolve(this.onEvent(event, payload)).catch(e => { this.metrics.errors++; this.log.error('onEvent error', event, e?.message); });
  }
  /* ---- cooldowns ---- */
  cooldown(key, ms){
    const now = Date.now();
    const until = this.cooldowns.get(key) || 0;
    if (until > now) return false;
    this.cooldowns.set(key, now + (ms || this.options.cooldownDefaultMs));
    return true;
  }
  /* ---- HTTP with retry ---- */
  async _http(method, path, body=null, opts={}){
    const url = this.server + path;
    const headers = { 'Content-Type':'application/json' };
    const tok = opts.token || this.token;
    if (tok) headers['Authorization'] = 'Bearer ' + tok;
    if (this.botToken) headers['X-Bot-Token'] = this.botToken;
    if (this.adminBotKey) headers['X-Admin-Bot-Key'] = this.adminBotKey;
    let lastErr;
    for (let i=0;i<this.options.retries;i++){
      try {
        const ctrl = new AbortController(); const t = setTimeout(()=>ctrl.abort(), this.options.requestTimeoutMs);
        const res = await fetchFn(url, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
        clearTimeout(t);
        const txt = await res.text();
        const json = txt ? (()=>{ try { return JSON.parse(txt); } catch { return { raw:txt }; }})() : {};
        if (!res.ok) { lastErr = Object.assign(new Error(`HTTP ${res.status}`), { status:res.status, body:json }); if (res.status>=400 && res.status<500) throw lastErr; }
        else return json;
      } catch (e) {
        lastErr = e; this.metrics.errors++;
        await new Promise(r=>setTimeout(r, 200 * Math.pow(2, i)));
      }
    }
    throw lastErr;
  }
  async requestModAction(name, payload){
    this.metrics.actions++;
    return this._http('POST','/api/admin/do', { name, payload });
  }
  async flag({ targetType, targetId, reason, score=1, evidence=null }){
    this.metrics.flags++;
    return this._http('POST','/api/bot/flag', { targetType, targetId, reason, score, evidence, by:this.name });
  }
  async dm(username, text){ return this._http('POST', `/api/bot/dm/${encodeURIComponent(username)}`, { text }); }
  /* ---- lifecycle ---- */
  onShutdown(fn){ this.shutdownHandlers.push(fn); }
  async stop(){
    this._stopping = true;
    this._stopHeartbeat();
    try { this.emitEvent('bot.offline', { name:this.name }); } catch {}
    try { this.socket?.disconnect(); } catch {}
    for (const fn of this.shutdownHandlers) { try { await fn(); } catch {} }
  }
}
module.exports = { BaseBot };
