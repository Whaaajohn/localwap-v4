'use strict';
const { BaseBot } = require('../_base/BaseBot');
class WelcomeBot extends BaseBot {
  listenEvents(){ return ['user.created']; }
  async onEvent(event, evt){
    const u = evt?.actor || evt?.data || {};
    const username = u.username || u.u;
    if (!username) return;
    if (!this.cooldown(`w:${username}`, 24*60*60_000)) return;
    await this.dm(username, process.env.WELCOME_MESSAGE || `Welcome ${username}! Read the rules in /api/moderation/categories. Have fun.`).catch(()=>{});
  }
}
module.exports = WelcomeBot;
