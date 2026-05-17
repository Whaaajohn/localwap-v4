'use strict';
const { BaseBot } = require('../_base/BaseBot');
class CrisisBot extends BaseBot {
  listenEvents(){ return ['crisis.escalation','security.raid.detected','security.dox.detected']; }
  async onEvent(event, evt){
    if (event === 'crisis.escalation' && this.cooldown('crisis-on', 60_000)) {
      await this.requestModAction('crisis.enable', { reason:'CrisisBot auto', ttlMinutes: parseInt(process.env.CRISIS_AUTO_TTL_MIN||'15',10) }).catch(()=>{});
    }
    if (event === 'security.dox.detected' && this.cooldown('crisis-dox', 60_000)) {
      /* dox → broadcast urgent admin alert */
      await this._http('POST','/api/admin/broadcast', { text:'DOX content detected; admin attention needed.', level:'error' }).catch(()=>{});
    }
  }
}
module.exports = CrisisBot;
