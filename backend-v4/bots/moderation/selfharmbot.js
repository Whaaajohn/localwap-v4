'use strict';
const { BaseBot } = require('../_base/BaseBot');
const { scanText } = require('../../lib/security/patterns');
class SelfHarmBot extends BaseBot {
  listenEvents(){ return ['post.created','comment.created','message.created','dm.created']; }
  async onEvent(event, evt){
    const d = evt?.data || {}; if (!d.text) return;
    const f = scanText(d.text);
    if (f.selfharm.length === 0) return;
    this.emitEvent('security.selfharm.detected', { targetId: d.id, authorId: d.authorId });
    /* compassionate DM, never delete */
    const author = d.authorUsername;
    if (author && this.cooldown(`sh:${author}`, 24*60*60_000)) {
      const msg = process.env.SELFHARM_MESSAGE || 'Hey, please reach out for help. You are not alone. (US 988, UK 116 123, EU 116 123).';
      await this.dm(author, msg).catch(()=>{});
    }
  }
}
module.exports = SelfHarmBot;
