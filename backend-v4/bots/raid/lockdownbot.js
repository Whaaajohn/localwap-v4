'use strict';
const { BaseBot } = require('../_base/BaseBot');
class LockdownBot extends BaseBot {
  listenEvents(){ return ['security.raid.detected','crisis.escalation']; }
  async onEvent(event, evt){
    if (!this.cooldown('lockdown', 5*60_000)) return;
    await this.requestModAction('server.lockdown', { reason:'lockdownbot trigger', durationMinutes: 15 }).catch(()=>{});
  }
}
module.exports = LockdownBot;
