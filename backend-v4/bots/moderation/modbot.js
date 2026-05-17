'use strict';
const { BaseBot } = require('../_base/BaseBot');
class ModBot extends BaseBot {
  listenEvents(){ return ['report.created','content.flagged']; }
  async onEvent(event, evt){
    const d = evt?.data || {};
    if (event === 'report.created' && this.cooldown(`r:${d.id}`, 30_000)) {
      await this._http('POST','/api/moderation/queue/triage', { id:d.id }).catch(()=>{});
    }
  }
}
module.exports = ModBot;
