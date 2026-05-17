'use strict';
const EventEmitter = require('events');
const { makeEvent } = require('../config/events');

class EventBus extends EventEmitter {
  constructor({ logger, audit, io } = {}){
    super();
    this.setMaxListeners(500);
    this.logger = logger || console;
    this.audit = audit || (()=>{});
    this.io = io || null;
    this.metrics = Object.create(null);
  }
  attachIO(io){ this.io = io; }
  publish(type, payload = {}){
    const evt = makeEvent(type, payload);
    this.metrics[type] = (this.metrics[type]||0)+1;
    try { this.emit(type, evt); this.emit('*', evt); }
    catch (e) { this.logger.error?.('eventbus emit fail', type, e?.message); }
    if (this.io) {
      try { this.io.to('bot:listen').emit(type, evt); this.io.to('admin:dash').emit(type, evt); }
      catch (e) { this.logger.error?.('eventbus io fail', type, e?.message); }
    }
    if (type.startsWith('mod.') || type.startsWith('crisis.') || type.startsWith('admin.')) {
      try { this.audit(evt); } catch {}
    }
    return evt;
  }
  /* room-targeted emit */
  emitTo(room, type, payload){
    if (!this.io) return;
    const evt = makeEvent(type, payload);
    try { this.io.to(room).emit(type, evt); } catch {}
    return evt;
  }
}
module.exports = { EventBus };
