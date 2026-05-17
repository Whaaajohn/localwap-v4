'use strict';
const { BaseBot } = require('../_base/BaseBot');
class VerificationBot extends BaseBot {
  listenEvents(){ return ['user.created','follow.created']; }
  async onEvent(event, evt){
    const d = evt?.data || evt?.actor || {};
    if (event === 'follow.created') {
      const tid = d.targetId || evt?.target?.id; if (!tid) return;
      const thr = parseInt(process.env.VERIFY_FOLLOWER_THRESHOLD||'1000',10);
      const r = await this._http('GET',`/api/users/${encodeURIComponent(d.targetUsername||tid)}`).catch(()=>null);
      if (r && r.followersCount >= thr && !r.badges?.includes('verified') && this.cooldown(`v:${tid}`, 60_000)) {
        await this.requestModAction('user.verify', { targetType:'user', targetId:tid, reason:'auto-verify' }).catch(()=>{});
      }
    }
  }
}
module.exports = VerificationBot;
