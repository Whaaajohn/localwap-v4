'use strict';
const { BaseBot } = require('../_base/BaseBot');
class RaidBot extends BaseBot {
  constructor(o){ super(o); this.joins=[]; }
  listenEvents(){ return ['user.created','invite.accepted']; }
  async onEvent(event, evt){
    const now = Date.now();
    this.joins = this.joins.filter(t => now - t < 60_000);
    this.joins.push(now);
    const thr = parseInt(process.env.BOT_ANTI_RAID_JOIN_PER_MIN||'10',10);
    if (this.joins.length >= thr) { this.emitEvent('security.raid.detected', { count:this.joins.length, perMin:thr }); }
  }
}
module.exports = RaidBot;
