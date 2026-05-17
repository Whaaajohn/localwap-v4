'use strict';
/* Single source of truth for event names. Import from here everywhere. */
const E = Object.freeze({
  // user
  USER_CREATED:        'user.created',
  USER_LOGIN:          'user.login',
  USER_LOGOUT:         'user.logout',
  USER_UPDATED:        'user.updated',
  USER_DELETED:        'user.deleted',
  USER_BLOCKED:        'user.blocked',
  USER_MUTED:          'user.muted',
  USER_QUARANTINED:    'user.quarantined',
  USER_SHADOWBANNED:   'user.shadowbanned',
  USER_VERIFIED:       'user.verified',
  USER_SETTINGS_SYNCED:'user.settings.synced',

  // session/auth
  SESSION_REFRESHED:   'session.refreshed',
  SESSION_REVOKED:     'session.revoked',
  REFRESH_REUSE:       'session.refresh.reuse',

  // social graph
  FOLLOW_CREATED:      'follow.created',
  FOLLOW_REMOVED:      'follow.removed',
  FOLLOW_REQUESTED:    'follow.requested',
  FOLLOW_ACCEPTED:     'follow.accepted',
  FOLLOW_REJECTED:     'follow.rejected',
  FOLLOW_CANCELED:     'follow.canceled',

  // content
  POST_CREATED:        'post.created',
  POST_UPDATED:        'post.updated',
  POST_DELETED:        'post.deleted',
  POST_REACTED:        'post.reacted',
  COMMENT_CREATED:     'comment.created',
  COMMENT_UPDATED:     'comment.updated',
  COMMENT_DELETED:     'comment.deleted',
  COMMENT_LIKED:       'comment.liked',
  COMMENT_REPORTED:    'comment.reported',

  // chat / dm
  MESSAGE_CREATED:     'message.created',
  MESSAGE_UPDATED:     'message.updated',
  MESSAGE_DELETED:     'message.deleted',
  MESSAGE_PINNED:      'message.pinned',
  DM_CREATED:          'dm.created',
  TYPING:              'chat.typing',

  // moderation
  REPORT_CREATED:      'report.created',
  REPORT_RESOLVED:     'report.resolved',
  CONTENT_FLAGGED:     'content.flagged',
  USER_FLAGGED:        'user.flagged',
  MOD_ACTION_REQUESTED:'mod.action.requested',
  MOD_ACTION_APPLIED:  'mod.action.applied',
  APPEAL_CREATED:      'appeal.created',
  APPEAL_RESOLVED:     'appeal.resolved',

  // bot bus
  BOT_HEARTBEAT:       'bot.heartbeat',
  BOT_ONLINE:          'bot.online',
  BOT_OFFLINE:         'bot.offline',
  BOT_FLAG:            'bot.flag',
  BOT_VOTE:            'bot.vote',
  BOT_AUDIT:           'bot.audit',
  BOT_METRIC:          'bot.metric',

  // server / community
  SERVER_CREATED:      'server.created',
  SERVER_LOCKDOWN:     'server.lockdown',
  SERVER_UNLOCKED:     'server.unlocked',
  CHANNEL_CREATED:     'channel.created',
  CHANNEL_FROZEN:      'channel.frozen',
  COMMUNITY_CREATED:   'community.created',
  INVITE_CREATED:      'invite.created',
  INVITE_ACCEPTED:     'invite.accepted',

  // crisis
  CRISIS_ENABLED:      'crisis.enabled',
  CRISIS_DISABLED:     'crisis.disabled',
  CRISIS_ESCALATION:   'crisis.escalation',
  EMERGENCY_BROADCAST: 'crisis.broadcast',

  // xp / quests
  XP_AWARDED:          'xp.awarded',
  XP_LEVELED_UP:       'xp.leveledUp',
  STREAK_INCREMENTED:  'xp.streak.incremented',
  STREAK_BROKEN:       'xp.streak.broken',
  QUEST_PROGRESS:      'quest.progress',
  QUEST_COMPLETED:     'quest.completed',
  ACHIEVEMENT_UNLOCKED:'achievement.unlocked',
  BADGE_GRANTED:       'badge.granted',
  REPUTATION_CHANGED:  'reputation.changed',
  SEASON_STARTED:      'season.started',
  SEASON_ENDED:        'season.ended',

  // system
  SYSTEM_BROADCAST:    'system.broadcast',
  SYSTEM_NOTIFICATION: 'system.notification',
  AUDIT_LOG:           'audit.log',
  RATE_LIMITED:        'system.rate_limited',
  UPLOAD_BLOCKED:      'upload.blocked',
  ANTI_RAID_TRIGGERED: 'security.raid.detected',
  ANTI_SCAM_TRIGGERED: 'security.scam.detected',
  ANTI_PHISH_TRIGGERED:'security.phish.detected',
  ANTI_DOX_TRIGGERED:  'security.dox.detected',
  ANTI_SPAM_TRIGGERED: 'security.spam.detected',
  TOXICITY_DETECTED:   'security.toxicity.detected',
  SELFHARM_DETECTED:   'security.selfharm.detected',
});

/* Standard payload helper */
function makeEvent(type, { actor=null, target=null, data={}, meta={} } = {}){
  return {
    id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2,10)}`,
    type, ts: Date.now(), actor, target, data, meta
  };
}

module.exports = { E, makeEvent };
