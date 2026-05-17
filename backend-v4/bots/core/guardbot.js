'use strict';
const { BaseBot } = require('../_base/BaseBot');
const { scanText, severity } = require('../../lib/security/patterns');
class GuardBot extends BaseBot {
  listenEvents(){ return ['post.created','comment.created','message.created','dm.created']; }
  async onEvent(event, evt){
    const data = evt?.data || evt; if (!data) return;
    const text = data.text || data.content || '';
    if (!text) return;
    const f = scanText(text);
    const sev = severity(f);
    this.confidence = Math.min(1, sev/10);
    if (sev >= 1) {
      const targetType = event.split('.')[0];
      const targetId = data.id || data.postId || data.commentId || data.messageId;
      await this.flag({ targetType, targetId, reason:'guard.scan', score: sev, evidence:f });
      if (sev >= 5 && this.cooldown(`req:${targetId}`, 30_000)) {
        await this.requestModAction('content.delete', { targetType, targetId, reason:'auto-guard severity '+sev }).catch(()=>{});
      }
    }
  }
}
module.exports = GuardBot;
