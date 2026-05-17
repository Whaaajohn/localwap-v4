'use strict';
const { BaseBot } = require('../_base/BaseBot');
class AppealsBot extends BaseBot {
  listenEvents(){ return ['appeal.created']; }
  async onEvent(event, evt){
    const d = evt?.data || {};
    /* Notify mods queue endpoint */
    await this._http('POST','/api/admin/notify-mods', { kind:'appeal', appealId:d.id }).catch(()=>{});
  }
}
module.exports = AppealsBot;
