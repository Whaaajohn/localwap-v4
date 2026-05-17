'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { store, bus } = deps;
const { E } = require('../../config/events');
const { ensureSettings } = require('../core/helpers');
const { authRequired } = require('../core/middleware');

router.get('/api/settings', authRequired, (req, res) => res.json(ensureSettings(req.user.id)));
router.patch('/api/settings', authRequired, (req, res) => {
  const cur = ensureSettings(req.user.id);
  const patch = req.body || {};
  Object.assign(cur, patch);
  store.save();
  bus.emitTo('u:' + req.user.id, E.USER_SETTINGS_SYNCED, cur);
  bus.publish(E.USER_SETTINGS_SYNCED, { actor: { id: req.user.id } });
  res.json(cur);
});

module.exports = router;
