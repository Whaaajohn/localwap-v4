'use strict';
const { isAllowedRoute, isActorAllowed, CRISIS_ALLOWED_SOCKET_EVENTS } = require('../config/crisis');
const { E } = require('../config/events');

class CrisisMode {
  constructor({ store, bus, audit, logger }){
    this.store = store; this.bus = bus; this.audit = audit; this.logger = logger || console;
    this.state = store.data.crisis = store.data.crisis || { enabled:false, since:0, until:0, reason:'', enabledBy:null, escalation:{ count:0, windowStart:0 } };
    this._tick = setInterval(()=>this._maybeAutoExit(), 30_000).unref();
  }
  isOn(){ return !!this.state.enabled && (this.state.until === 0 || this.state.until > Date.now()); }
  enable({ actor, reason, ttlMinutes=0 }){
    this.state.enabled = true;
    this.state.since = Date.now();
    this.state.until = ttlMinutes>0 ? Date.now() + ttlMinutes*60_000 : 0;
    this.state.reason = reason || '';
    this.state.enabledBy = actor?.id || actor?.username || 'system';
    this.store.save();
    this.bus.publish(E.CRISIS_ENABLED, { actor, data:{ reason:this.state.reason, until:this.state.until } });
    this.audit({ kind:'crisis.enable', actor:this.state.enabledBy, reason, until:this.state.until });
    return this.state;
  }
  disable({ actor, unlockKey }){
    if (process.env.CRISIS_UNLOCK_KEY && unlockKey !== process.env.CRISIS_UNLOCK_KEY) {
      const e = new Error('Invalid unlock key'); e.status = 403; throw e;
    }
    this.state.enabled = false; this.state.until = 0;
    this.store.save();
    this.bus.publish(E.CRISIS_DISABLED, { actor });
    this.audit({ kind:'crisis.disable', actor: actor?.id||'system' });
    return this.state;
  }
  noteSecuritySignal(){
    const now = Date.now();
    const win = parseInt(process.env.CRISIS_ESC_WINDOW_MS||'60000',10);
    const thr = parseInt(process.env.CRISIS_ESC_THRESHOLD||'25',10);
    if (now - this.state.escalation.windowStart > win) { this.state.escalation = { count:0, windowStart: now }; }
    this.state.escalation.count += 1;
    if (this.state.escalation.count >= thr && !this.isOn()) {
      this.bus.publish(E.CRISIS_ESCALATION, { data:{ count:this.state.escalation.count, threshold:thr } });
      if (process.env.CRISIS_AUTO_ESCALATE === 'true') {
        this.enable({ actor:{ id:'system', username:'system' }, reason:'auto-escalated by security signals', ttlMinutes: parseInt(process.env.CRISIS_AUTO_TTL_MIN||'15',10) });
      }
    }
  }
  _maybeAutoExit(){
    if (this.state.enabled && this.state.until && this.state.until <= Date.now()) {
      this.state.enabled = false; this.state.until = 0; this.store.save();
      this.bus.publish(E.CRISIS_DISABLED, { actor:{ id:'system' }, data:{ reason:'ttl_expired' } });
      this.audit({ kind:'crisis.disable.auto', reason:'ttl_expired' });
    }
  }
  /* express middleware */
  middleware(){
    return (req, res, next) => {
      if (!this.isOn()) return next();
      if (isAllowedRoute(req.path)) return next();
      if (isActorAllowed(req.actor)) return next();
      this.bus.publish('system.rate_limited', { actor:req.actor, data:{ route:req.path, reason:'crisis' } });
      return res.status(503).json({ error:'crisis_mode', message:'Platform is in emergency lockdown.', until:this.state.until });
    };
  }
  /* socket guard for connection */
  socketUseConnection(){
    return (socket, next) => {
      if (!this.isOn()) return next();
      if (isActorAllowed(socket.actor)) return next();
      return next(new Error('crisis_mode'));
    };
  }
  /* per-event socket guard */
  isSocketEventAllowed(socket, event){
    if (!this.isOn()) return true;
    if (isActorAllowed(socket.actor)) return true;
    return CRISIS_ALLOWED_SOCKET_EVENTS.has(event);
  }
}
module.exports = { CrisisMode };
