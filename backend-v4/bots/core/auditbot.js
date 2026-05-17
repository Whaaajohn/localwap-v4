'use strict';
const fs = require('fs');
const path = require('path');
const { BaseBot } = require('../_base/BaseBot');
class AuditBot extends BaseBot {
  constructor(opts){
    super(opts);
    this.dir = path.resolve(opts.options?.auditDir || './logs');
    fs.mkdirSync(this.dir, { recursive:true });
    this.file = path.join(this.dir, `bot-audit-${new Date().toISOString().slice(0,10)}.log`);
    this.stream = fs.createWriteStream(this.file, { flags:'a' });
    this.onShutdown(() => { try { this.stream.end(); } catch {} });
  }
  listenEvents(){ return ['*']; }
  async onEvent(event, evt){
    if (!event.startsWith('mod.') && !event.startsWith('crisis.') && !event.startsWith('admin.') && !event.startsWith('security.') && event !== 'bot.flag') return;
    try { this.stream.write(JSON.stringify({ event, evt }) + '\n'); } catch {}
  }
}
module.exports = AuditBot;
