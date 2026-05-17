'use strict';
const { BaseBot } = require('../_base/BaseBot');
const { scanText } = require('../../lib/security/patterns');
class ToxicityBot extends BaseBot {
  listenEvents(){ return ['post.created','comment.created','message.created','dm.created']; }
  async onEvent(event, evt){
    const d = evt?.data || {};
    const text = d.text || ''; if (!text) return;
    const f = scanText(text);
    const tox = f.hate.length*4 + f.threat.length*5 + f.banned.length;
    if (tox >= 3) {
      await this.flag({ targetType:event.split('.')[0], targetId: d.id, reason:'toxicity', score: Math.min(10,tox), evidence:{ hate:f.hate, threat:f.threat } });
      if (this.cooldown(`tox:${d.id}`, 30_000)) this.emitEvent('security.toxicity.detected', { targetId:d.id, score:tox });
    }
  }
}
module.exports = ToxicityBot;
