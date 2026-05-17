'use strict';
const { ROLES } = require('./permissions');

/* Allowed routes during crisis. Everything else 503s. */
const CRISIS_ALLOW_ROUTES = [
  /^\/api\/health$/,
  /^\/api\/version$/,
  /^\/api\/auth\/me$/,
  /^\/api\/admin\/.*$/,
  /^\/api\/crisis\/.*$/,
  /^\/api\/moderation\/.*$/,
  /^\/api\/audit\/.*$/,
  /^\/$/,
];
const CRISIS_ALLOWED_ROLES = new Set([ROLES.ADMIN, ROLES.ADMINBOT, ROLES.CRISISBOT, ROLES.BOT]);
const CRISIS_ALLOWED_BOT_NAMES = new Set([
  'adminbot','backupadminbot','crisisbot','lockdownbot','auditbot','guardbot','antiraidbot'
]);
const CRISIS_ALLOWED_SOCKET_EVENTS = new Set([
  'admin.subscribe','admin.action','admin.alert','admin.broadcast',
  'crisis.subscribe','crisis.update','crisis.broadcast',
  'bot.heartbeat','bot.audit','bot.metric','bot.flag','bot.vote',
  'system.broadcast','ping'
]);
function isAllowedRoute(pathname){
  return CRISIS_ALLOW_ROUTES.some(rx => rx.test(pathname));
}
function isActorAllowed(actor){
  if (!actor) return false;
  if (CRISIS_ALLOWED_ROLES.has(actor.role)) return true;
  if (actor.isBot && actor.botName && CRISIS_ALLOWED_BOT_NAMES.has(String(actor.botName).toLowerCase())) return true;
  return false;
}
module.exports = { CRISIS_ALLOW_ROUTES, CRISIS_ALLOWED_ROLES, CRISIS_ALLOWED_BOT_NAMES, CRISIS_ALLOWED_SOCKET_EVENTS, isAllowedRoute, isActorAllowed };
