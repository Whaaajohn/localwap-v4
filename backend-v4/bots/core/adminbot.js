'use strict';
const { BaseBot } = require('../_base/BaseBot');
class AdminBot extends BaseBot {
  constructor(opts){ super(opts); this.flagWindow = []; this.actionLadder = ['warn','mute','quarantine','shadow','ban','lockdown','crisis']; this.ladderIdx = new Map(); }
  listenEvents(){ return ['bot.flag','content.flagged','user.flagged','security.raid.detected','security.scam.detected','security.phish.detected','security.dox.detected','security.toxicity.detected','crisis.escalation']; }
  async onEvent(event, evt){
    const d = evt?.data || {};
    const targetId = d.targetId || d.id;
    if (!targetId) return;
    const score = d.score || 1;
    this.flagWindow.push({ ts:Date.now(), targetId, score, by:d.by||'?' });
    const cutoff = Date.now() - 60_000;
    this.flagWindow = this.flagWindow.filter(f => f.ts >= cutoff);
    const fused = this.flagWindow.filter(f => f.targetId === targetId);
    const totalScore = fused.reduce((s,f)=>s+f.score,0);
    const distinctBots = new Set(fused.map(f => f.by)).size;
    this.confidence = Math.min(1, totalScore/15);
    if (event === 'crisis.escalation' && this.cooldown('crisis-trigger', 60_000)) {
      await this.requestModAction('crisis.enable', { reason:'admin-bot-fused-escalation', ttlMinutes: 15 }).catch(e=>this.log.error(e?.message));
      return;
    }
    if (totalScore >= 12 && distinctBots >= 3) await this._escalate(targetId, d.targetType||'content', 'ban', { totalScore, distinctBots });
    else if (totalScore >= 8) await this._escalate(targetId, d.targetType||'content', 'quarantine', { totalScore, distinctBots });
    else if (totalScore >= 5) await this._escalate(targetId, d.targetType||'content', 'mute', { totalScore });
    else if (totalScore >= 3) await this._escalate(targetId, d.targetType||'content', 'warn', { totalScore });
  }
  async _escalate(targetId, targetType, action, ev){
    if (!this.cooldown(`act:${targetId}:${action}`, 60_000)) return;
    this.log.warn(`escalate ${action} on ${targetType}:${targetId}`, ev);
    const map = { warn:'mod.warn', mute:'mod.mute', quarantine:'mod.quarantine', shadow:'mod.shadow', ban:'mod.ban', lockdown:'server.lockdown', crisis:'crisis.enable' };
    await this.requestModAction(map[action], { targetType, targetId, reason:`auto:${action}`, evidence:ev }).catch(e=>this.log.error('escalate fail', e?.message));
  }
}
module.exports = AdminBot;
