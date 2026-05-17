'use strict';
const { BaseBot } = require('../_base/BaseBot');
const { scanText } = require('../../lib/security/patterns');
class ScamBot extends BaseBot {
  listenEvents(){ return ['post.created','comment.created','message.created','dm.created']; }
  async onEvent(event, evt){ const d=evt?.data||{}; if(!d.text) return; const f=scanText(d.text); if(f.scam.length){ this.emitEvent('security.scam.detected',{targetId:d.id, hits:f.scam}); await this.flag({targetType:event.split('.')[0], targetId:d.id, reason:'scam', score: 3+f.scam.length, evidence:f.scam}); } }
}
module.exports = ScamBot;
