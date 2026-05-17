'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { DB, store, bus } = deps;
const { E } = require('../../config/events');
const { uid, now, getUserByName } = require('../core/helpers');
const { authRequired } = require('../core/middleware');
const { limiter } = require('../core/limiters');

router.post('/api/users/:name/follow', authRequired, limiter('follow'), (req, res) => {
  const target = getUserByName(req.params.name); if (!target) return res.status(404).json({ error: 'not_found' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'no_self_follow' });
  const exists = Object.values(DB.follows).find(f => f.followerId === req.user.id && f.followingId === target.id);
  if (exists) return res.status(409).json({ error: 'already_following' });
  if (target.private) {
    const dup = Object.values(DB.followRequests).find(r => r.fromId === req.user.id && r.toId === target.id && r.status === 'pending');
    if (dup) return res.status(409).json({ error: 'request_pending' });
    const id = uid();
    DB.followRequests[id] = { id, fromId: req.user.id, toId: target.id, status: 'pending', createdAt: now() };
    store.save();
    bus.publish(E.FOLLOW_REQUESTED, { actor: { id: req.user.id, username: req.user.username }, target: { id: target.id, username: target.username } });
    bus.emitTo('u:' + target.id, E.FOLLOW_REQUESTED, { actor: { id: req.user.id, username: req.user.username } });
    return res.json({ ok: true, requested: true });
  }
  const id = uid();
  DB.follows[id] = { id, followerId: req.user.id, followingId: target.id, createdAt: now() };
  store.save();
  bus.publish(E.FOLLOW_CREATED, { actor: { id: req.user.id, username: req.user.username }, target: { id: target.id, username: target.username }, data: { targetId: target.id, targetUsername: target.username } });
  bus.emitTo('u:' + target.id, E.FOLLOW_CREATED, { actor: { id: req.user.id, username: req.user.username } });
  res.json({ ok: true, following: true });
});
router.post('/api/users/:name/unfollow', authRequired, (req, res) => {
  const target = getUserByName(req.params.name); if (!target) return res.status(404).json({ error: 'not_found' });
  const f = Object.values(DB.follows).find(x => x.followerId === req.user.id && x.followingId === target.id);
  if (!f) return res.status(404).json({ error: 'not_following' });
  delete DB.follows[f.id]; store.save();
  bus.publish(E.FOLLOW_REMOVED, { actor: { id: req.user.id }, target: { id: target.id } });
  res.json({ ok: true });
});
router.get('/api/follow-requests/incoming', authRequired, (req, res) => res.json(Object.values(DB.followRequests).filter(r => r.toId === req.user.id && r.status === 'pending')));
router.get('/api/follow-requests/outgoing', authRequired, (req, res) => res.json(Object.values(DB.followRequests).filter(r => r.fromId === req.user.id && r.status === 'pending')));
router.post('/api/follow-requests/:fromName/accept', authRequired, (req, res) => {
  const from = getUserByName(req.params.fromName); if (!from) return res.status(404).json({ error: 'not_found' });
  const r = Object.values(DB.followRequests).find(x => x.fromId === from.id && x.toId === req.user.id && x.status === 'pending');
  if (!r) return res.status(404).json({ error: 'no_request' });
  r.status = 'accepted';
  const id = uid();
  DB.follows[id] = { id, followerId: from.id, followingId: req.user.id, createdAt: now() };
  store.save();
  bus.publish(E.FOLLOW_ACCEPTED, { actor: { id: req.user.id }, target: { id: from.id } });
  bus.publish(E.FOLLOW_CREATED, { actor: { id: from.id, username: from.username }, target: { id: req.user.id, username: req.user.username }, data: { targetId: req.user.id, targetUsername: req.user.username } });
  res.json({ ok: true });
});
router.post('/api/follow-requests/:fromName/reject', authRequired, (req, res) => {
  const from = getUserByName(req.params.fromName); if (!from) return res.status(404).json({ error: 'not_found' });
  const r = Object.values(DB.followRequests).find(x => x.fromId === from.id && x.toId === req.user.id && x.status === 'pending');
  if (!r) return res.status(404).json({ error: 'no_request' });
  r.status = 'rejected'; store.save();
  bus.publish(E.FOLLOW_REJECTED, { actor: { id: req.user.id }, target: { id: from.id } });
  res.json({ ok: true });
});
router.post('/api/follow-requests/:toName/cancel', authRequired, (req, res) => {
  const to = getUserByName(req.params.toName); if (!to) return res.status(404).json({ error: 'not_found' });
  const r = Object.values(DB.followRequests).find(x => x.fromId === req.user.id && x.toId === to.id && x.status === 'pending');
  if (!r) return res.status(404).json({ error: 'no_request' });
  r.status = 'canceled'; store.save();
  bus.publish(E.FOLLOW_CANCELED, { actor: { id: req.user.id }, target: { id: to.id } });
  res.json({ ok: true });
});

module.exports = router;
