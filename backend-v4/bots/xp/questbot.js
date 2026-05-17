'use strict';
const { BaseBot } = require('../_base/BaseBot');
class QuestBot extends BaseBot {
  listenEvents(){ return ['quest.completed','xp.leveledUp','achievement.unlocked']; }
  async onEvent(event, evt){
    const uid = evt?.actor?.id; if (!uid) return;
    /* DM congrats sparingly */
    if (event === 'xp.leveledUp' && evt?.data?.level && evt.data.level % 5 === 0 && this.cooldown(`lvl:${uid}`, 60_000)) {
      const u = await this._http('GET',`/api/admin/user-by-id/${encodeURIComponent(uid)}`).catch(()=>null);
      if (u?.username) await this.dm(u.username, `Level ${evt.data.level} reached. Great work.`).catch(()=>{});
    }
  }
}
module.exports = QuestBot;
