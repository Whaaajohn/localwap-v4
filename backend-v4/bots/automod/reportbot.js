'use strict';
const { BaseBot } = require('../_base/BaseBot');
class ReportBot extends BaseBot {
  listenEvents(){ return ['report.created']; }
  async onEvent(event, evt){
    const d = evt?.data || {};
    /* if many reports against same target in window => flag */
    if (!this._counts) this._counts = new Map();
    const key = `${d.targetType}:${d.targetId}`;
    const arr = (this._counts.get(key)||[]).filter(t => Date.now()-t < 5*60_000);
    arr.push(Date.now()); this._counts.set(key, arr);
    if (arr.length >= 3) await this.flag({ targetType:d.targetType, targetId:d.targetId, reason:'mass-report', score: Math.min(10, arr.length), evidence:{ reports:arr.length } });
  }
}
module.exports = ReportBot;
