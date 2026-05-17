'use strict';
const router = require('express').Router();
const deps = require('../core/deps');
const { DB, crisis } = deps;

router.get('/', (_req, res) => res.type('text').send('social-backend v4 running. See /api/health'));
router.get('/api/health', (_req, res) => res.json({ ok: true, version: 4, crisis: crisis.isOn(), uptime: process.uptime(), users: Object.keys(DB.users).length }));
router.get('/api/version', (_req, res) => res.json({ version: 4, name: 'social-backend' }));

module.exports = router;
