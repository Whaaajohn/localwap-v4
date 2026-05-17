'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { bus, crisis } = deps;
const { E } = require('../../config/events');
const { authRequired, memoryUpload, persistUpload } = require('../core/middleware');
const { limiter } = require('../core/limiters');

router.post('/api/media/upload', authRequired, limiter('upload'), memoryUpload.single('file'), (req, res, next) => {
  try {
    if (crisis.isOn()) return res.status(503).json({ error: 'crisis_mode' });
    if (!req.file) return res.status(400).json({ error: 'no_file' });
    const meta = persistUpload(req, req.file, req.body?.purpose || 'media');
    res.json(meta);
  } catch (e) { bus.publish(E.UPLOAD_BLOCKED, { actor: req.actor, data: { error: e.message } }); next(e); }
});

module.exports = router;
