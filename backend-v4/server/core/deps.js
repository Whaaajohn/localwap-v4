'use strict';
const log = require('../../lib/logger');
const { Store } = require('../../lib/store');
const { Audit } = require('../../lib/audit');
const { EventBus } = require('../../lib/eventBus');
const { CrisisMode } = require('../../lib/crisisMode');
const { XPEngine } = require('../../lib/xpEngine');
const { CFG } = require('./config');

const store = new Store(CFG.dataDir);
const DB = store.ensure({
  users: {}, usersByName: {}, posts: {}, comments: {}, drafts: {}, scheduled: {},
  reactions: {}, follows: {}, followRequests: {}, blocks: {}, mutes: {},
  servers: {}, channels: {}, communities: {}, invites: {}, webhooks: {},
  messages: {}, dms: {}, dmIndex: {}, notifications: {}, settings: {},
  reports: {}, moderationQueue: {}, modLog: [], appeals: {},
  bots: {}, botTokens: {}, sessions: { refreshFamilies: {}, revoked: {} },
  searchHistory: {}, savedSearches: {}, hashtagFollows: {},
  serverSettings: {}, communitySettings: {},
  badges: {}, karma: {}, titles: {},
  crisis: { enabled: false }, lockdownLog: [], adminActions: [],
  bannedIps: {}, bannedUsers: {},
  uploads: {},
  invitesAccepted: {},
});

const audit = new Audit(CFG.logDir);
const bus = new EventBus({ logger: log, audit: (e) => audit.write({ kind: 'event', evt: e }) });
const crisis = new CrisisMode({ store, bus, audit: (e) => audit.write({ kind: 'crisis', ...e }), logger: log });
const xpEngine = new XPEngine({ store, bus });

// `io` is attached after socket setup in server.js
const deps = { CFG, log, store, DB, audit, bus, crisis, xpEngine, io: null };

module.exports = deps;
