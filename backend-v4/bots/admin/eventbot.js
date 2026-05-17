'use strict';
const { BaseBot } = require('../_base/BaseBot');
class EventBot extends BaseBot {
  /* Aggregates and re-broadcasts standardized events to dashboard */
  listenEvents(){ return ['*']; }
  async onEvent(event, evt){ /* passive forwarder; no action */ }
}
module.exports = EventBot;
