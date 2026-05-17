'use strict';
const { BaseBot } = require('../_base/BaseBot');
class AntiRaidBot extends BaseBot {
  listenEvents(){ return ['security.raid.detected']; }
  async onEvent(event, evt){
    if (!this.cooldown('antiraid', 5*60_000)) return;
    await this.requestModAction('server.lockdown', { reason:'auto antiraid' }).catch(()=>{});
    /* Tighten signup rate via admin action */
    await this.requestModAction('admin.tighten', { area:'signup', factor:0.1 }).catch(()=>{});
  }
}
module.exports = AntiRaidBot;
