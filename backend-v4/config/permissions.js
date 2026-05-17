'use strict';
const ROLES = Object.freeze({
  USER:      'user',
  MOD:       'mod',
  ADMIN:     'admin',
  BOT:       'bot',
  ADMINBOT:  'adminbot',
  CRISISBOT: 'crisisbot',
});
const SCOPES = Object.freeze({
  READ:           'read',
  WRITE:          'write',
  DM:             'dm',
  MOD_READ:       'mod.read',
  MOD_ACT:        'mod.act',
  ADMIN_ACT:      'admin.act',
  CRISIS_ACT:     'crisis.act',
  XP_AWARD:       'xp.award',
  AUDIT_WRITE:    'audit.write',
  ANALYTICS_READ: 'analytics.read',
  USER_FLAG:      'user.flag',
  CONTENT_FLAG:   'content.flag',
});
const BOT_DEFAULT_SCOPES = {
  guardbot:        [SCOPES.READ, SCOPES.MOD_READ, SCOPES.CONTENT_FLAG, SCOPES.USER_FLAG],
  adminbot:        [SCOPES.READ, SCOPES.MOD_READ, SCOPES.MOD_ACT, SCOPES.ADMIN_ACT, SCOPES.CRISIS_ACT, SCOPES.AUDIT_WRITE, SCOPES.ANALYTICS_READ],
  backupadminbot:  [SCOPES.READ, SCOPES.MOD_READ, SCOPES.MOD_ACT, SCOPES.ADMIN_ACT, SCOPES.AUDIT_WRITE],
  modbot:          [SCOPES.READ, SCOPES.MOD_READ, SCOPES.MOD_ACT, SCOPES.CONTENT_FLAG],
  spambot:         [SCOPES.READ, SCOPES.CONTENT_FLAG, SCOPES.USER_FLAG],
  raidbot:         [SCOPES.READ, SCOPES.USER_FLAG, SCOPES.MOD_READ],
  antiraidbot:     [SCOPES.READ, SCOPES.MOD_ACT, SCOPES.USER_FLAG],
  scambot:         [SCOPES.READ, SCOPES.CONTENT_FLAG, SCOPES.USER_FLAG],
  doxbot:          [SCOPES.READ, SCOPES.CONTENT_FLAG, SCOPES.USER_FLAG],
  toxicitybot:     [SCOPES.READ, SCOPES.CONTENT_FLAG, SCOPES.USER_FLAG],
  selfharmbot:     [SCOPES.READ, SCOPES.CONTENT_FLAG, SCOPES.DM],
  welcomebot:      [SCOPES.READ, SCOPES.DM],
  verificationbot: [SCOPES.READ, SCOPES.MOD_ACT, SCOPES.DM],
  appealsbot:      [SCOPES.READ, SCOPES.MOD_READ, SCOPES.DM],
  ticketbot:       [SCOPES.READ, SCOPES.DM, SCOPES.MOD_READ],
  auditbot:        [SCOPES.READ, SCOPES.AUDIT_WRITE, SCOPES.ANALYTICS_READ],
  analyticsbot:    [SCOPES.READ, SCOPES.ANALYTICS_READ],
  questbot:        [SCOPES.READ, SCOPES.XP_AWARD],
  xpbot:           [SCOPES.READ, SCOPES.XP_AWARD],
  eventbot:        [SCOPES.READ, SCOPES.XP_AWARD],
  crisisbot:       [SCOPES.READ, SCOPES.CRISIS_ACT, SCOPES.ADMIN_ACT, SCOPES.MOD_ACT, SCOPES.AUDIT_WRITE],
  lockdownbot:     [SCOPES.READ, SCOPES.MOD_ACT, SCOPES.ADMIN_ACT],
  reportbot:       [SCOPES.READ, SCOPES.CONTENT_FLAG, SCOPES.USER_FLAG, SCOPES.MOD_READ],
  shadowmodbot:    [SCOPES.READ, SCOPES.MOD_ACT],
};
function hasScope(actor, scope){
  if (!actor) return false;
  if (actor.role === ROLES.ADMIN) return true;
  return Array.isArray(actor.scopes) && actor.scopes.includes(scope);
}
function isPrivileged(actor){
  if (!actor) return false;
  return [ROLES.ADMIN, ROLES.ADMINBOT, ROLES.CRISISBOT].includes(actor.role) || hasScope(actor, SCOPES.ADMIN_ACT);
}
module.exports = { ROLES, SCOPES, BOT_DEFAULT_SCOPES, hasScope, isPrivileged };
