'use strict';
const { BaseBot } = require('../_base/BaseBot');
/* Listens to all activity events and forwards to /api/xp/award (server unifies via XPEngine). */
class XPBot extends BaseBot {
  listenEvents(){ return ['post.created','comment.created','post.reacted','message.created','follow.created','user.login']; }
  async onEvent(event, evt){
    const uid = evt?.actor?.id || evt?.data?.authorId;
    if (!uid) return;
    if (!this.cooldown(`xp:${uid}:${event}`, 1000)) return;
    await this._http('POST','/api/xp/award', { uid, action:event }).catch(()=>{});
  }
}
module.exports = XPBot;
