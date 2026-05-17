'use strict';
const { BaseBot } = require('../_base/BaseBot');
class SpamBot extends BaseBot {
  constructor(o){ super(o); this.recent = new Map(); /* uid -> [{ ts, text }] */ }
  listenEvents(){ return ['post.created','comment.created','message.created','dm.created']; }
  async onEvent(event, evt){
    const d = evt?.data || {}; const uid = d.authorId; if (!uid) return;
    const arr = (this.recent.get(uid)||[]).filter(x => Date.now()-x.ts < parseInt(process.env.BOT_BURST_WINDOW_MS||'8000',10));
    arr.push({ ts:Date.now(), text:String(d.text||'').slice(0,200) });
    this.recent.set(uid, arr);
    const burstMax = parseInt(process.env.BOT_BURST_MAX||'5',10);
    const repeatMax = parseInt(process.env.BOT_REPEAT_MAX||'3',10);
    const score = (arr.length >= burstMax ? 3 : 0) + (arr.filter(x=>x.text===arr.at(-1).text).length >= repeatMax ? 4 : 0);
    if (score >= 3) {
      await this.flag({ targetType:'user', targetId: uid, reason:'spam', score, evidence:{ burst:arr.length } });
      this.emitEvent('security.spam.detected', { targetId: uid, score });
      if (score >= 5 && this.cooldown(`mute:${uid}`, 5*60_000)) await this.requestModAction('mod.mute', { targetType:'user', targetId:uid, durationMinutes: parseInt(process.env.BOT_MUTE_MINUTES||'15',10), reason:'auto-spam' }).catch(()=>{});
    }
  }
}
module.exports = SpamBot;
