'use strict';
const { BaseBot } = require('../_base/BaseBot');
class TicketBot extends BaseBot {
  listenEvents(){ return ['report.created','appeal.created']; }
  async onEvent(event, evt){
    const d = evt?.data || {};
    /* ack via DM if user given */
    if (d.byUsername && this.cooldown(`tk:${d.byUsername}:${event}`, 60_000)) {
      await this.dm(d.byUsername, `Ticket received (${event}). Ref: ${d.id||'n/a'}.`).catch(()=>{});
    }
  }
}
module.exports = TicketBot;
