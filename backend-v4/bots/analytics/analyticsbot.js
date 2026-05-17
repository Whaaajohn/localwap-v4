'use strict';
const fs = require('fs');
const path = require('path');
const { BaseBot } = require('../_base/BaseBot');
class AnalyticsBot extends BaseBot {
  constructor(o){ super(o); this.dir = path.resolve(o.options?.analyticsDir || './analytics'); fs.mkdirSync(this.dir,{recursive:true}); this.counts = Object.create(null); setInterval(()=>this._flush(), parseInt(process.env.ANALYTICS_FLUSH_MS||'60000',10)).unref?.(); this.onShutdown(()=>this._flush()); }
  listenEvents(){ return ['*']; }
  async onEvent(event, evt){ this.counts[event] = (this.counts[event]||0)+1; }
  _flush(){ const file = path.join(this.dir, `analytics-${new Date().toISOString().slice(0,10)}.json`); try { let prev={}; try { prev = JSON.parse(fs.readFileSync(file,'utf8')); } catch {} for (const k of Object.keys(this.counts)) prev[k] = (prev[k]||0)+this.counts[k]; fs.writeFileSync(file, JSON.stringify(prev,null,2)); this.counts = Object.create(null); } catch (e) { this.log.error('flush', e?.message); } }
}
module.exports = AnalyticsBot;
