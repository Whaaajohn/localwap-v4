'use strict';
const { BaseBot } = require('../_base/BaseBot');
const { scanText } = require('../../lib/security/patterns');
class DoxBot extends BaseBot {
  listenEvents(){ return ['post.created','comment.created','message.created','dm.created']; }
  async onEvent(event, evt){ const d=evt?.data||{}; if(!d.text) return; const f=scanText(d.text); if(f.dox.length){ this.emitEvent('security.dox.detected',{targetId:d.id}); await this.flag({targetType:event.split('.')[0], targetId:d.id, reason:'dox', score: 5, evidence:'redacted'}); if (this.cooldown(`dox:${d.id}`, 30_000)) await this.requestModAction('content.delete',{targetType:event.split('.')[0], targetId:d.id, reason:'dox'}).catch(()=>{}); } }
}
module.exports = DoxBot;
