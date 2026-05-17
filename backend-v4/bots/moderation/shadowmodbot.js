'use strict';
const { BaseBot } = require('../_base/BaseBot');
class ShadowModBot extends BaseBot {
  listenEvents(){ return ['user.flagged']; }
  async onEvent(event, evt){
    const d = evt?.data || {};
    if ((d.score||0) >= 7 && this.cooldown(`shadow:${d.targetId}`, 5*60_000)) {
      await this.requestModAction('mod.shadow', { targetType:'user', targetId:d.targetId, reason:'auto-shadow' }).catch(()=>{});
    }
  }
}
module.exports = ShadowModBot;
