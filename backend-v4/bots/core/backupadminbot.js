'use strict';
const AdminBot = require('./adminbot');
class BackupAdminBot extends AdminBot {
  /* Activates when adminbot heartbeat is stale > 90s */
  constructor(opts){ super(opts); this.lastAdminHb = Date.now(); this.active = false; setInterval(()=>this._check(), 15_000).unref?.(); }
  listenEvents(){ return ['bot.heartbeat','bot.flag','content.flagged','user.flagged','crisis.escalation']; }
  async onEvent(event, evt){
    const d = evt?.data || {};
    if (event === 'bot.heartbeat' && d.name === 'adminbot') { this.lastAdminHb = Date.now(); this.active = false; return; }
    if (this.active) return super.onEvent(event, evt);
  }
  _check(){
    const stale = Date.now() - this.lastAdminHb > 90_000;
    if (stale && !this.active) { this.active = true; this.log.warn('AdminBot stale; activating BackupAdminBot'); }
  }
}
module.exports = BackupAdminBot;
