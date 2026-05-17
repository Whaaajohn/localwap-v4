# social-backend v4

Use ngrok to expose.

## Requirements
- Node.js 18+
- npm or pnpm

## Quick start
```bash
npm install
cp .env.example .env
# edit .env — at minimum:
#   JWT_SECRET, JWT_REFRESH_SECRET, BOT_TOKEN_SECRET,
#   ADMIN_BOT_KEY, CRISIS_UNLOCK_KEY, ADMIN_PASS, BOT_PASS_DEFAULT
node server.js          # terminal 1
node bot.js             # terminal 2
ngrok http 4000         # optional — expose for your frontend
```

The server refuses to start if any required secret is missing or set to a known
default value (see `lib/security/envCheck.js`).

## Files
- `server.js` — single-file Express + Socket.IO backend (kept as one file).
- `bot.js` — main bot engine; loads every bot in `bots/` and connects them.
- `bots/` — one class per bot, organized by domain.
- `config/` — events, permissions, crisis matrix, rate-limit profiles.
- `lib/` — XP engine, event bus, crisis mode, security primitives, store, audit.
- `tests/system.test.yaml` — declarative end-to-end test spec.
- `scripts/` — backup, restore, rotate-logs, seed.

## Crisis mode
- Toggle: `POST /api/crisis/enable` (admin) — body `{ "enabled": true, "reason": "...", "ttlMinutes": 15 }`.
- Auto: triggered after `CRISIS_ESC_THRESHOLD` security signals in `CRISIS_ESC_WINDOW_MS`.
- During crisis: every non-admin/non-bot HTTP route returns 503; sockets only accept allow-listed events; rate limits drop to `CRISIS_RATE_FACTOR` of normal.
- Disable: `POST /api/crisis/disable` with `{ "enabled": false, "unlockKey": "<CRISIS_UNLOCK_KEY>" }`.

## Bots
All bots live in `bots/`. Each extends `bots/_base/BaseBot.js` (heartbeat,
cooldowns, retries, reconnect, scopes, metrics, audit, graceful stop).
`bot.js` registers each bot account on first run via the admin API and
logs in with a per-bot password from `BOT_<NAME>_PASS` or `BOT_PASS_DEFAULT`.

## Admin actions (action ladder)
`POST /api/admin/do` with `{ "name": "<action>", "payload": {...} }`. Available:
`mod.warn`, `mod.mute`, `mod.quarantine`, `mod.shadow`, `mod.ban`,
`content.delete`, `user.verify`, `server.lockdown`, `server.broadcast`,
`crisis.enable`, `crisis.disable`, `admin.tighten`, `rollback`.
`rollback` restores the previous state of supported actions
(`content.delete`).

## Events
Single source of truth: `config/events.js`. Standard payload:
`{ id, type, ts, actor, target, data, meta }`. Both server routes and bots
import event names from this file — no string drift.

## ngrok
```bash
ngrok http 4000
# then point your frontend at the https URL ngrok prints
```

## Backup / restore
```bash
node scripts/backup.js      # snapshots ./data into ./backups
node scripts/restore.js <backup-file>
node scripts/rotate-logs.js
```

## Tests
`tests/system.test.yaml` is a declarative spec describing every flow this
backend must satisfy. Wire it into your runner of choice.
